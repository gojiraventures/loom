/**
 * Turns a gate run into one plain-English pass/fail list.
 *
 *   npx tsx scripts/gate/summarize.mts .gate/runs/<run>.json > .gate/runs/<run>.md
 */
import { readFileSync } from 'node:fs';
import { CHECKS, type CheckId, type GateResult } from '../../src/lib/gate/types';

const file = process.argv[2];
const run = JSON.parse(readFileSync(file, 'utf8')) as { snapshot_taken_at: string; checker_model: string | null; results: GateResult[] };
const results = [...run.results].sort((a, b) => a.blockers.length - b.blockers.length);

const out: string[] = [];
out.push(`# Gate run: ${results.filter((r) => r.pass).length} of ${results.length} pass`);
out.push(`Snapshot ${run.snapshot_taken_at}. ${file.includes('code-only') ? 'Code checks and link checks only (independent checker not run).' : `Independent checker: ${run.checker_model}.`}\n`);

// Site-wide totals by check
const totals = new Map<CheckId, { n: number; reports: number }>();
for (const r of results) {
  const seen = new Set<CheckId>();
  for (const b of r.blockers) {
    const t = totals.get(b.check) ?? { n: 0, reports: 0 };
    t.n++; if (!seen.has(b.check)) { t.reports++; seen.add(b.check); }
    totals.set(b.check, t);
  }
}
out.push('## By problem\n');
out.push('| Problem | Reports | Instances | Cause | Change at the source |');
out.push('|---|---|---|---|---|');
for (const [k, t] of [...totals].sort((a, b) => b[1].reports - a[1].reports)) {
  const c = CHECKS[k];
  out.push(`| ${c.name} | ${t.reports} | ${t.n} | ${c.cause} (${c.status}) | ${c.source_fix} |`);
}

out.push('\n## By report\n');
for (const r of results) {
  const counts = new Map<CheckId, number>();
  for (const b of r.blockers) counts.set(b.check, (counts.get(b.check) ?? 0) + 1);
  out.push(`### ${r.pass ? 'PASS' : 'FAIL'}: ${r.title}`);
  if (r.pass) { out.push('All checks ran and found nothing.\n'); continue; }
  out.push([...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${CHECKS[k].name} (${n})`).join(' · '));
  // Up to 2 examples per problem, most informative first
  for (const [k] of [...counts].sort((a, b) => b[1] - a[1])) {
    for (const b of r.blockers.filter((x) => x.check === k).slice(0, 2)) {
      out.push(`- **${CHECKS[k].name}** — ${b.where}: ${b.reason}${b.excerpt ? ` _“${b.excerpt}”_` : ''}`);
    }
  }
  out.push('');
}
console.log(out.join('\n'));
