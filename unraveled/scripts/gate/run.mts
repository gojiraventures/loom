/**
 * Runs every published report through the publishing gate. REPORT-ONLY: reads
 * .gate/snapshot.json, fetches public source pages, asks the checker, and
 * writes results to .gate/runs/. Changes nothing live.
 *
 *   npx tsx --env-file=.env.local scripts/gate/run.mts [slug-substring ...]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { runGate } from '../../src/lib/gate/gate';
import { codeChecks, reusedPassages } from '../../src/lib/gate/code-checks';
import { askOpenAI, CHECKER_MODEL, usage } from '../../src/lib/gate/checker';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { GateResult, ReportRow } from '../../src/lib/gate/types';

const { taken_at, reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { taken_at: string; reports: ReportRow[] };
// --code-only: code checks and source fetching, no checker calls (no model spend).
const codeOnly = process.argv.includes('--code-only');
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const todo = only.length ? reports.filter((r) => only.some((s) => r.slug?.includes(s))) : reports;
const fetchSource = cachedFetcher('.gate/cache');
const stamp = (codeOnly ? 'code-only-' : '') + new Date().toISOString().slice(0, 19).replace(/:/g, '');
mkdirSync('.gate/runs', { recursive: true });

async function codeOnlyGate(r: ReportRow): Promise<GateResult> {
  const { blockers, notes } = codeChecks(r);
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
    const res: GateResult = codeOnly ? await codeOnlyGate(r) : await runGate(r, { ask: askOpenAI, fetchSource, corpus: reports, concurrency: 6 });
    results.push(res);
    console.log(`${res.pass ? 'PASS' : 'FAIL'} ${res.slug} — ${res.blockers.length} blocker(s) in ${Math.round((Date.now() - t0) / 1000)}s [${usage.calls} calls so far]`);
    writeFileSync(`.gate/runs/${stamp}.json`, JSON.stringify({ snapshot_taken_at: taken_at, checker_model: CHECKER_MODEL, usage, results }, null, 1));
  }
}));
console.log(`\n${results.filter((r) => r.pass).length}/${results.length} pass. ${usage.calls} checker calls, ${usage.input_tokens} in / ${usage.output_tokens} out tokens. -> .gate/runs/${stamp}.json`);
