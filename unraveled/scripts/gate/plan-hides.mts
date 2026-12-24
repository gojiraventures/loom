/**
 * Plans safe removals (hide, never delete) from a gate run. Read-only.
 *
 *   npx tsx scripts/gate/plan-hides.mts .gate/runs/<run>.json [slug-substring ...] > .gate/hides.json
 *
 * Output: { [slug]: { hides, words_before, words_after, by_kind } }. The local
 * page preview reads this file through GATE_PREVIEW_HIDES (development only).
 */
import { readFileSync } from 'node:fs';
import { applyHides, planHides, visibleWords } from '../../src/lib/gate/hides';
import type { GateResult, ReportRow } from '../../src/lib/gate/types';

const run = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { results: GateResult[] };
const only = process.argv.slice(3);
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const out: Record<string, unknown> = {};
for (const g of run.results.filter((x) => !only.length || only.some((s) => x.slug.includes(s)))) {
  const r = reports.find((x) => x.slug === g.slug);
  if (!r) continue;
  const hides = planHides(r, g);
  const before = visibleWords(r);
  const after = visibleWords(applyHides(r, hides));
  const byKind: Record<string, number> = {};
  for (const h of hides) byKind[`${h.why}/${h.kind}`] = (byKind[`${h.why}/${h.kind}`] ?? 0) + 1;
  out[g.slug] = { title: g.title, words_before: before, words_after: after, left_pct: Math.round((after / before) * 100), by_kind: byKind, hides };
}
console.log(JSON.stringify(out, null, 1));
