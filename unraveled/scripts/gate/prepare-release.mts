/**
 * Prepares one change for Mike's approval screen (gate item 1). For each report in the file:
 *   1. reads what is live (live_version),
 *   2. adds the change to the live plan and makes a release candidate (the database freezes the
 *      exact report, plan and cards and fingerprints them),
 *   3. runs the full gate on that frozen version against what is live (gpt-6.1-terra),
 *   4. records the gate run.
 * It cannot approve anything: approval happens only on the screen, from Mike's account with
 * two-step login. The service key can make candidates and record gate runs, nothing more.
 *
 *   npx tsx --env-file=.env.local scripts/gate/prepare-release.mts <change.json> [--batch "label"] [--code-only]
 *
 * --code-only runs the code checks and the removed-claims check only (no source fetching); for test
 * copies. Production releases always run the full gate.
 *
 * change.json: [{ "slug": "...", "remove_hides": [{ "path": "..." }], "add_hides": [Hide], "add_edits": [Edit], "add_hide_entities": [slug], "add_hide_audio": true, "card_edits": [{kind, slug, bio?, context?}], "note": "..." }]
 */
import { spend } from '../../src/lib/gate/budget';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { answerStore, releaseStore } from '../../src/lib/gate/answers';
import { fileProofMemory, reuseLine } from '../../src/lib/gate/proof-memory';
import { askOpenAI, CHECKER_MODEL } from '../../src/lib/gate/checker';
import { FALSE_OR_CONTRADICTORY, gateCandidate, type Version } from '../../src/lib/gate/release';
import { cachedFetcher } from '../../src/lib/gate/source-text';

interface Change { removal_reasons?: Record<string, string>; remove_hides?: { path: string }[]; slug: string; add_hides?: unknown[]; add_edits?: unknown[]; add_hide_entities?: string[]; add_hide_audio?: boolean; card_edits?: unknown[]; note?: string; /** Label of the release this change belongs to: its reruns reuse identical fresh answers. */ release?: string }
const [file] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--batch');
const batch = process.argv.includes('--batch') ? process.argv[process.argv.indexOf('--batch') + 1] : null;
if (!file) { console.error('usage: prepare-release.mts <change.json> [--batch label]'); process.exit(2); }
const changes = JSON.parse(readFileSync(file, 'utf8')) as Change[];
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
console.log(`database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host}`);
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;
// What earlier runs proved (R108 1): reused until something it depends on changes, 60 days at most.
const proofMemory = fileProofMemory('.gate/proofs');
const codeOnly = process.argv.includes('--code-only');
const fetchSource = codeOnly ? undefined : cachedFetcher('.gate/cache');
// A retry really fetches the page again (and refreshes the cache), for sources cited by changed text.
const refetch = codeOnly ? undefined : cachedFetcher('.gate/cache', 0);
const { data: removedRows, error: re } = await db.from('removed_claims').select('*').order('id');
if (re) throw new Error(`could not read removed_claims: ${re.message}`);
const removed = (removedRows ?? []).map((r) => ({ claim: r.claim as string, tier: (r.tier ?? 'false') as 'false' | 'unsupported' }));

for (const ch of changes) {
  const { data: d } = await db.from('topic_dossiers').select('id, title, published').eq('slug', ch.slug).single();
  if (!d) throw new Error(`no report ${ch.slug}`);
  const { data: live, error: le } = await db.rpc('live_version', { dossier: d.id });
  if (le || !live) throw new Error(`live_version failed: ${le?.message}`);
  const base = (live.plan ?? { hides: [], edits: [], hide_entities: [], hide_audio: false }) as { hides: unknown[]; edits: unknown[]; hide_entities: string[]; hide_audio: boolean };
  // A take-down hide lifted because this release replaces the hidden text with a corrected, gated
  // version (Mike, 27 Dec). Refuses when the hide is not there, so it can never silently do nothing.
  let baseHides = (base.hides ?? []) as { kind?: string; path?: string }[];
  for (const r of ch.remove_hides ?? []) {
    if (!baseHides.some((h) => h.kind === 'field' && h.path === r.path)) throw new Error(`remove_hides: no field hide on ${r.path} in the live plan`);
    if (!(ch.add_edits ?? []).some((e) => (e as { path?: string }).path === r.path)) throw new Error(`remove_hides: ${r.path} is lifted but nothing replaces its text`);
    baseHides = baseHides.filter((h) => !(h.kind === 'field' && h.path === r.path));
    console.log(`  lifting the hide on ${r.path}: this release replaces its text`);
  }
  const plan = { ...base, hides: [...baseHides, ...(ch.add_hides ?? [])], edits: [...(base.edits ?? []), ...(ch.add_edits ?? [])],
    hide_entities: [...new Set([...(base.hide_entities ?? []), ...(ch.add_hide_entities ?? [])])], hide_audio: base.hide_audio || ch.add_hide_audio === true };
  const { data: cand, error: ce } = await db.from('release_candidates')
    .insert({ dossier_id: d.id, is_new_report: !d.published, plan, card_edits: ch.card_edits ?? [], note: ch.note ?? null, batch })
    .select('id, fingerprint, report, cards, plan').single();
  if (ce || !cand) throw new Error(`could not make the candidate: ${ce?.message}`);
  const fresh = ch.release ? releaseStore('.gate/release-answers', `${ch.slug}--${ch.release}`, CHECKER_MODEL, askOpenAI) : { ask: askOpenAI, reused: 0, asked: 0 };
  // A candidate whose run does not finish is retired at once, so it can never be approved (Mike, 27 Dec).
  const retire = (why: string) => db.from('gate_runs').insert({ candidate_id: cand.id, fingerprint: cand.fingerprint, verdict: 'fail',
    fixed: [], new_failures: [], still_open: [], soft_fails: [], checker: `retired: ${why}` });
  const res = await gateCandidate(
    { report: cand.report as Version['report'], plan: cand.plan, cards: cand.cards as Version['cards'], isNewReport: !d.published },
    d.published ? { report: live.report, plan: live.plan, cards: live.cards } : null,
    // Reruns of one release reuse identical fresh answers (Mike, 27 Dec); the conflict check is always fresh.
    { ask, askFresh: fresh.ask, askConflicts: askOpenAI, refetch, removed, fetchSource, concurrency: 6, removalReasons: ch.removal_reasons,
      proofMemory, runId: `${ch.slug} ${new Date().toISOString().slice(0, 16)}` })
    .catch(async (e: Error) => { await retire('the gate run did not finish'); throw e; });
  if (ch.release) console.log(`  release ${ch.release}: ${fresh.reused} answers reused, ${fresh.asked} asked`);
  if (codeOnly) console.log('  (code checks and removed-claims check only)');
  // A code-only test copy is never for release: it is recorded as retired, so it cannot be approved by mistake (Mike, 27 Dec).
  const { error: ge } = await db.from('gate_runs').insert({ candidate_id: cand.id, fingerprint: cand.fingerprint, verdict: codeOnly ? 'fail' : res.verdict,
    fixed: res.fixed, new_failures: res.newFailures, still_open: res.stillOpen, soft_fails: res.softFails, checker: codeOnly ? `retired: code-only test copy (it found: ${res.verdict})` : `${CHECKER_MODEL}; ${reuseLine(res.reused)}` });
  if (ge) throw new Error(`could not record the gate run: ${ge.message}`);
  console.log(`${d.title}: candidate ${cand.id} (${String(cand.fingerprint).slice(0, 8)}) → ${res.verdict}; fixed ${res.fixed.length}, new ${res.newFailures.length}, still open ${res.stillOpen.length}, sign-offs ${res.softFails.length}`);
  for (const i of res.newFailures) console.log(`  NEW ${i.check} @ ${i.where}: ${i.reason.slice(0, 160)}`);
  // Old problems do not block, but false or contradictory ones go to the top of the fix list (once).
  const worst = res.stillOpen.filter((i) => FALSE_OR_CONTRADICTORY.has(i.check));
  if (worst.length && d.published) {
    const { data: open } = await db.from('gate_fix_items').select('field, error').eq('dossier_id', d.id).eq('status', 'open');
    const have = new Set((open ?? []).map((f) => `${f.field}|${f.error}`));
    const rows = worst.map((i) => ({ dossier_id: d.id, field: i.path, error: `FALSE OR CONTRADICTORY (${i.check}): ${i.where}. ${i.reason}`.slice(0, 2000), instruction: 'Found on the live page by the gate; fix or hide it through Releases.', batch: `gate run ${new Date().toISOString().slice(0, 10)}` }))
      .filter((r) => !have.has(`${r.field}|${r.error}`));
    if (rows.length) {
      const { error: fe } = await db.from('gate_fix_items').insert(rows);
      console.log(fe ? `  could not add to the fix list: ${fe.message}` : `  added ${rows.length} false or contradictory old problem(s) to the top of the fix list`);
    }
  }
}

console.log(spend.summary());
