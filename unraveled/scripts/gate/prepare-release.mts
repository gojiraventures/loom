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
 * change.json: [{ "slug": "...", "remove_hides": [{ "path": "..." }], "add_hides": [Hide], "add_edits": [Edit], "add_hide_entities": [slug], "add_hide_audio": true, "proof_quotes": [{claim, source, quote}], "card_edits": [{kind, slug, bio?, context?}], "note": "..." }]
 */
import { spend } from '../../src/lib/gate/budget';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { answerStore, releaseStore } from '../../src/lib/gate/answers';
import { fileProofMemory, reuseLine } from '../../src/lib/gate/proof-memory';
import { askOpenAI, CHECKER_MODEL } from '../../src/lib/gate/checker';
import { FALSE_OR_CONTRADICTORY, gateCandidate, type Version } from '../../src/lib/gate/release';
import { cachedFetcher, type MoreReaders } from '../../src/lib/gate/source-text';
import { doiRecord, readings } from '../../src/lib/gate/more-reading';
import { MAX_CHARS } from '../../src/lib/gate/fetch-notes';
import { buildReleasePlan, type ReleaseChange as Change } from '../../src/lib/gate/release-plan';

// R113 3: the source texts in the old .gate/cache were saved before long sources stopped being cut at 400,000
// characters. Releases read .gate/cache-r88, which only the fixed fetcher has written (as the rehearsal runs did).
if (MAX_CHARS < 3_000_000) throw new Error('This code still cuts long sources.');
const CACHE = '.gate/cache-r88';
const [file] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--batch');
const batch = process.argv.includes('--batch') ? process.argv[process.argv.indexOf('--batch') + 1] : null;
// R130 3: "does it matter to a reader" for the checker's own faults; off unless given (needs migration 023 for gate_runs.noted).
const matters = process.argv.includes('--matters');
if (!file) { console.error('usage: prepare-release.mts <change.json> [--batch label]'); process.exit(2); }
const changes = JSON.parse(readFileSync(file, 'utf8')) as Change[];
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
console.log(`database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host}`);
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;
// What earlier runs proved (R108 1): reused until something it depends on changes, 60 days at most.
const proofMemory = fileProofMemory('.gate/proofs');
const codeOnly = process.argv.includes('--code-only');
// R130 1: with --more-reading, sources that can't be read are tried with a browser on this Mac (pages built by script;
// never past a bot check) and, for a DOI, its Crossref and OpenAlex record; reading records in .gate/source-reads.json
// count (only if Mike allows them; none are made by this script).
const moreReading = process.argv.includes('--more-reading');
const fetchJSONPublic = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'unraveledtruth-gate (source check)' } }); return r.ok ? r.json() : null; };
async function browserReader(): Promise<MoreReaders['browser']> {
  // Loaded by name: it is a development dependency, installed on this Mac only when Mike says the browser may be used.
  type Page = { goto: (u: string, o: object) => Promise<unknown>; title: () => Promise<string>; innerText: (sel: string) => Promise<string>; close: () => Promise<void> };
  const name = 'playwright-core';
  const pw = await (import(name) as Promise<{ chromium: { launch: () => Promise<{ newPage: () => Promise<Page>; close: () => Promise<void> }> } }>).catch(() => null);
  if (!pw) { console.log('  the browser reader is not installed (playwright-core); pages built by script stay unread'); return undefined; }
  const browser = await pw.chromium.launch();
  process.on('exit', () => { void browser.close(); });
  return async (url) => {
    const page = await browser.newPage();
    try { await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 }); return { title: await page.title(), text: await page.innerText('body') }; }
    finally { await page.close(); }
  };
}
const more: MoreReaders | undefined = moreReading && !codeOnly ? { browser: await browserReader(), record: (doi) => doiRecord(doi, fetchJSONPublic) } : undefined;
const fetchSource = codeOnly ? undefined : cachedFetcher(CACHE, 72, more);
// A retry really fetches the page again (and refreshes the cache), for sources cited by changed text.
const refetch = codeOnly ? undefined : cachedFetcher(CACHE, 0, more);
const { data: removedRows, error: re } = await db.from('removed_claims').select('*').order('id');
if (re) throw new Error(`could not read removed_claims: ${re.message}`);
const removed = (removedRows ?? []).map((r) => ({ claim: r.claim as string, tier: (r.tier ?? 'false') as 'false' | 'unsupported' }));

for (const ch of changes) {
  const { data: d } = await db.from('topic_dossiers').select('id, title, published').eq('slug', ch.slug).single();
  if (!d) throw new Error(`no report ${ch.slug}`);
  const { data: live, error: le } = await db.rpc('live_version', { dossier: d.id });
  if (le || !live) throw new Error(`live_version failed: ${le?.message}`);
  const base = (live.plan ?? { hides: [], edits: [], hide_entities: [], hide_audio: false }) as Parameters<typeof buildReleasePlan>[0];
  for (const r of ch.remove_hides ?? []) console.log(`  lifting the hide on ${r.path}: this release replaces its text`);
  // The live plan plus the change, with the change's proof quotes (R113 3); a lifted hide must exist and be replaced.
  const plan = buildReleasePlan(base, ch);
  if (ch.proof_quotes) console.log(`  ${ch.proof_quotes.length} proof quotes`);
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
    { ask, askFresh: fresh.ask, askConflicts: askOpenAI, refetch, removed, fetchSource, concurrency: 6, removalReasons: ch.removal_reasons, matters, readings: moreReading ? readings('.gate/source-reads.json') : [],
      proofMemory, runId: `${ch.slug} ${new Date().toISOString().slice(0, 16)}` })
    .catch(async (e: Error) => { await retire('the gate run did not finish'); throw e; });
  if (ch.release) console.log(`  release ${ch.release}: ${fresh.reused} answers reused, ${fresh.asked} asked`);
  if (codeOnly) console.log('  (code checks and removed-claims check only)');
  // A code-only test copy is never for release: it is recorded as retired, so it cannot be approved by mistake (Mike, 27 Dec).
  const { error: ge } = await db.from('gate_runs').insert({ candidate_id: cand.id, fingerprint: cand.fingerprint, verdict: codeOnly ? 'fail' : res.verdict,
    fixed: res.fixed, new_failures: res.newFailures, still_open: res.stillOpen, soft_fails: res.softFails, ...(matters ? { noted: res.noted ?? [] } : {}), checker: codeOnly ? `retired: code-only test copy (it found: ${res.verdict})` : `${CHECKER_MODEL}; ${reuseLine(res.reused)}` });
  if (ge) throw new Error(`could not record the gate run: ${ge.message}`);
  console.log(`${d.title}: candidate ${cand.id} (${String(cand.fingerprint).slice(0, 8)}) → ${res.verdict}; fixed ${res.fixed.length}, new ${res.newFailures.length}, still open ${res.stillOpen.length}, sign-offs ${res.softFails.length}`);
  for (const i of res.newFailures) console.log(`  NEW ${i.check} @ ${i.where}: ${i.reason.slice(0, 160)}`);
  for (const i of res.noted ?? []) console.log(`  NOTED (doesn't block: ${i.why}) ${i.check} @ ${i.where}: ${i.reason.slice(0, 160)}`);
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
