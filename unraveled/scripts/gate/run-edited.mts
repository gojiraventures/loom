/**
 * Runs the full gate on the preview version of reports (stored report + verified
 * repairs + hides), so every change is checked by the independent checker the
 * same way as everything else. Read-only.
 *
 *   npx tsx --env-file=.env.local scripts/gate/run-edited.mts <plan.json> <before-run.json>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { answerStore } from '../../src/lib/gate/answers';
import { askOpenAI, CHECKER_MODEL } from '../../src/lib/gate/checker';
import { runGate } from '../../src/lib/gate/gate';
import { applyEdits, applyHides, type Edit, type Hide } from '../../src/lib/gate/hides';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { GateResult, ReportRow } from '../../src/lib/gate/types';

const plan = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Record<string, { edits: Edit[]; hides: Hide[] }>;
const before = JSON.parse(readFileSync(process.argv[3], 'utf8')) as { results: GateResult[] };
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const store = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI });
const fetchSource = cachedFetcher('.gate/cache');
const out: GateResult[] = [];
for (const [slug, p] of Object.entries(plan)) {
  const r = reports.find((x) => x.slug === slug)!;
  const shown = applyHides(applyEdits(r, p.edits), p.hides);
  const res = await runGate(shown, { ask: store.ask, fetchSource, corpus: reports, concurrency: 6 });
  out.push(res);
  const b = before.results.find((x) => x.slug === slug)!;
  const cnt = (g: GateResult) => g.blockers.reduce<Record<string, number>>((m, x) => ((m[x.check] = (m[x.check] ?? 0) + 1), m), {});
  console.error(`\n${slug}: ${b.blockers.length} -> ${res.blockers.length} blockers\n  before ${JSON.stringify(cnt(b))}\n  after  ${JSON.stringify(cnt(res))}`);
}
writeFileSync('.gate/runs/edited-preview.json', JSON.stringify({ checker_model: CHECKER_MODEL, results: out }, null, 1));
console.error(`\n${store.reused} answers reused.`);
