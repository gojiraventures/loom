/**
 * Runs every published report through the publishing gate. REPORT-ONLY: reads
 * .gate/snapshot.json, fetches public source pages, asks the checker, and
 * writes results to .gate/runs/. Changes nothing live.
 *
 *   npx tsx --env-file=.env.local scripts/gate/run.mts [slug-substring ...]          live, reusing stored answers
 *   npx tsx --env-file=.env.local scripts/gate/run.mts --batch [slug-substring ...]  half price, answers within 24h
 *
 * --batch: queues every question the answer store can't answer, then exits.
 * Run the same command again: it reports progress until the batch finishes,
 * then stores the answers and runs the gate again. Retries get their own
 * round; after 3 rounds anything still unanswered fails closed.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { runGate } from '../../src/lib/gate/gate';
import { codeChecks, reusedPassages } from '../../src/lib/gate/code-checks';
import { askOpenAI, CHECKER_MODEL, usage } from '../../src/lib/gate/checker';
import { answerStore } from '../../src/lib/gate/answers';
import { collectBatch, submitBatch } from '../../src/lib/gate/batch';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { GateResult, ReportRow } from '../../src/lib/gate/types';
import { createClient } from '@supabase/supabase-js';

const { taken_at, reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { taken_at: string; reports: ReportRow[] };
// --code-only: code checks and source fetching, no checker calls (no model spend).
const codeOnly = process.argv.includes('--code-only');
const dryRun = process.argv.includes('--dry-run'); // count the questions and estimate the cost; sends nothing
const batch = process.argv.includes('--batch') || dryRun;
const ANSWERS = '.gate/answers';
const STATE = '.gate/batch-state.json';
const MAX_ROUNDS = 3;

let round = 0;
if (batch && !dryRun && existsSync(STATE)) {
  const st = JSON.parse(readFileSync(STATE, 'utf8')) as { batch_id: string; round: number; questions: number; submitted_at: string };
  const c = await collectBatch(st.batch_id, ANSWERS);
  if (!c.done) {
    console.log(`Batch ${st.batch_id} (round ${st.round}, ${st.questions} questions, sent ${st.submitted_at}): ${c.status}${c.counts ? `, ${c.counts.completed} of ${c.counts.total} answered` : ''}. Run this command again later.`);
    process.exit(0);
  }
  console.log(`Batch ${st.batch_id} ${c.status}: ${c.stored} answers stored, ${c.not_stored} to ask again. ${usage.input_tokens} in / ${usage.output_tokens} out tokens.`);
  round = st.round;
  rmSync(STATE);
}
const store = answerStore(ANSWERS, CHECKER_MODEL, batch ? {} : { live: askOpenAI });
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const todo = only.length ? reports.filter((r) => only.some((s) => r.slug?.includes(s))) : reports;
const fetchSource = cachedFetcher('.gate/cache');
// Open fix-list items (gate_fix_items) block their report. If the list cannot be read the run stops:
// a gate that cannot see the fix list cannot pass anything (fail closed).
const openFixes = new Map<string, { id: number; field: string; error: string }[]>();
{
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', process.env.SUPABASE_SERVICE_ROLE_KEY ?? '');
  const { data, error } = await db.from('gate_fix_items').select('id, dossier_id, field, error').eq('status', 'open');
  if (error) { console.error(`Cannot read the fix list: ${error.message}. Stopping.`); process.exit(1); }
  for (const f of data ?? []) openFixes.set(f.dossier_id, [...(openFixes.get(f.dossier_id) ?? []), f]);
}
const stamp = (codeOnly ? 'code-only-' : '') + new Date().toISOString().slice(0, 19).replace(/:/g, '');
mkdirSync('.gate/runs', { recursive: true });

async function codeOnlyGate(r: ReportRow): Promise<GateResult> {
  const { blockers, notes } = codeChecks(r);
  for (const f of openFixes.get(r.id) ?? []) blockers.push({ check: 'open_fix_item', path: f.field, where: `Fix list item ${f.id}`, reason: `A recorded repair has not been made: ${f.error}` });
  const sources = r.synthesized_output.sources ?? [];
  const fetched = await Promise.all(sources.map((s) => (s.url && /^https?:\/\//i.test(s.url) ? fetchSource(s.url) : null)));
  for (const [i, s] of sources.entries()) {
    const st = fetched[i];
    if (!st) continue;
    if (st.verdict === 'dead') blockers.push({ check: 'dead_link', path: `sources.${i}.url`, where: `Source [${i + 1}]: ${s.title}`, reason: `The link is broken (HTTP ${st.status}).`, excerpt: s.url ?? undefined });
    else if (!st.text) notes.push({ check: 'check_could_not_run', path: `sources.${i}.url`, where: `Source [${i + 1}]: ${s.title}`, reason: `The checker will not be able to read this source: ${st.why_unreadable}` });
  }
  return { slug: r.slug ?? r.topic, title: r.synthesized_output.title || r.title, pass: false, blockers, notes: [...notes, ...reusedPassages(r, reports)],
    ran_at: new Date().toISOString(), checker_model: null, content_hash: '' };
}

const results: GateResult[] = [];
let next = 0;
await Promise.all(Array.from({ length: 3 }, async () => {
  while (next < todo.length) {
    const r = todo[next++];
    const t0 = Date.now();
    const res: GateResult = codeOnly ? await codeOnlyGate(r) : await runGate(r, { ask: store.ask, fetchSource, corpus: reports, concurrency: 6, openFixes: openFixes.get(r.id) ?? [] });
    results.push(res);
    if (batch && store.pending.length) continue; // answers still coming: no per-report verdicts yet
    console.log(`${res.pass ? 'PASS' : 'FAIL'} ${res.slug} — ${res.blockers.length} blocker(s) in ${Math.round((Date.now() - t0) / 1000)}s [${usage.calls} calls so far]`);
    if (!(batch && store.pending.length)) writeFileSync(`.gate/runs/${stamp}.json`, JSON.stringify({ snapshot_taken_at: taken_at, checker_model: CHECKER_MODEL, usage, results }, null, 1));
  }
}));
if (dryRun) {
  const inTok = Math.round(store.pending.reduce((n, p) => n + JSON.stringify(p.body).length, 0) / 4);
  console.log(`Dry run: ${store.pending.length} new questions for ${CHECKER_MODEL} (first round; retries add a few), about ${(inTok / 1e6).toFixed(2)}M input tokens. ${store.reused} answered from earlier runs. Nothing sent.`);
  process.exit(0);
}
if (batch && store.pending.length && round < MAX_ROUNDS) {
  const id = await submitBatch(store.pending);
  writeFileSync(STATE, JSON.stringify({ batch_id: id, round: round + 1, questions: store.pending.length, submitted_at: new Date().toISOString() }, null, 1));
  console.log(`Round ${round + 1}: sent ${store.pending.length} questions to the batch (${id}); ${store.reused} answered from earlier runs. Run this command again later.`);
  process.exit(0);
}
if (batch && store.pending.length) {
  writeFileSync(`.gate/runs/${stamp}.json`, JSON.stringify({ snapshot_taken_at: taken_at, checker_model: CHECKER_MODEL, usage, results }, null, 1));
  console.log(`${store.pending.length} questions still unanswered after ${MAX_ROUNDS} rounds; those checks fail closed.`);
}
console.log(`${store.reused} answers reused from earlier runs.`);
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} pass. ${usage.calls} checker calls, ${usage.input_tokens} in / ${usage.output_tokens} out tokens. -> .gate/runs/${stamp}.json`);
