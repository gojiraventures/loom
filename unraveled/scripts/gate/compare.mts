/**
 * What changed between two gate runs: totals by problem, flags that cleared,
 * flags that are new, and the reports whose count moved most.
 *
 *   npx tsx scripts/gate/compare.mts .gate/runs/<before>.json .gate/runs/<after>.json > .gate/runs/<after>.diff.md
 */
import { readFileSync } from 'node:fs';
import { CHECKS, type CheckId, type GateIssue, type GateResult } from '../../src/lib/gate/types';

type Run = { results: GateResult[]; usage?: { calls: number; input_tokens: number; output_tokens: number } };
const [a, b] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f, 'utf8')) as Run);
const key = (slug: string, i: GateIssue) => `${slug}|${i.check}|${i.path}|${(i.excerpt ?? i.reason).slice(0, 80)}`;
const flags = (r: Run) => new Map(r.results.flatMap((x) => x.blockers.map((i) => [key(x.slug, i), { slug: x.slug, title: x.title, i }] as const)));
const fa = flags(a);
const fb = flags(b);
const count = (r: Run, c: CheckId) => r.results.reduce((n, x) => n + x.blockers.filter((i) => i.check === c).length, 0);

const out: string[] = [];
const pass = (r: Run) => r.results.filter((x) => x.pass).length;
out.push(`# Gate rerun: what changed`);
out.push(`Before: ${pass(a)} of ${a.results.length} pass, ${fa.size} blockers. After: ${pass(b)} of ${b.results.length} pass, ${fb.size} blockers.`);
if (b.usage) out.push(`Checker spend this run: ${b.usage.calls} calls, ${b.usage.input_tokens} in / ${b.usage.output_tokens} out tokens.`);
out.push('\n## By problem\n');
out.push('| Problem | Before | After | Change |');
out.push('|---|---:|---:|---:|');
const checks = [...new Set([...fa.values(), ...fb.values()].map((x) => x.i.check))];
for (const c of checks.sort((x, y) => (count(b, y) - count(a, y)) - (count(b, x) - count(a, x)))) {
  const d = count(b, c) - count(a, c);
  out.push(`| ${CHECKS[c].name} | ${count(a, c)} | ${count(b, c)} | ${d > 0 ? '+' : ''}${d} |`);
}

out.push('\n## By report\n');
out.push('| Report | Before | After |');
out.push('|---|---:|---:|');
for (const x of [...b.results].sort((p, q) => p.blockers.length - q.blockers.length)) {
  const before = a.results.find((y) => y.slug === x.slug)?.blockers.length ?? 0;
  out.push(`| ${x.pass ? '**PASS** ' : ''}${x.title} | ${before} | ${x.blockers.length} |`);
}

const cleared = [...fa].filter(([k]) => !fb.has(k)).map(([, v]) => v);
const added = [...fb].filter(([k]) => !fa.has(k)).map(([, v]) => v);
const examples = (xs: typeof cleared, label: string) => {
  out.push(`\n## ${label} (${xs.length})\n`);
  const by = new Map<CheckId, typeof cleared>();
  for (const x of xs) by.set(x.i.check, [...(by.get(x.i.check) ?? []), x]);
  for (const [c, list] of [...by].sort((p, q) => q[1].length - p[1].length)) {
    out.push(`**${CHECKS[c].name}: ${list.length}**`);
    for (const x of list.slice(0, 3)) out.push(`- ${x.title} · ${x.i.where}: ${x.i.reason.slice(0, 220)}${x.i.excerpt ? ` _“${x.i.excerpt}”_` : ''}`);
    out.push('');
  }
};
examples(cleared, 'Flags that cleared');
examples(added, 'New flags');
console.log(out.join('\n'));
