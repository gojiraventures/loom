/**
 * Mike's rule (24 Dec): before hiding a culture entry, decide whether it is core
 * to the topic or filler. Filler is hidden; a core entry is hidden only if no
 * source can be found and verified for it. Read-only; writes .gate/core.json.
 *
 *   npx tsx --env-file=.env.local scripts/gate/core-cultures.mts [slug-substring ...]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { answerStore } from '../../src/lib/gate/answers';
import { askOpenAI, CHECKER_MODEL, classifyCultures } from '../../src/lib/gate/checker';
import { readerFields } from '../../src/lib/gate/fields';
import { citations, clip } from '../../src/lib/gate/text';
import { realTraditions } from '../../src/lib/gate/code-checks';
import type { ReportRow } from '../../src/lib/gate/types';

const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const only = process.argv.slice(2);
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;
const out: Record<string, unknown> = {};
for (const r of reports.filter((x) => !only.length || only.some((s) => x.slug?.includes(s)))) {
  const cultures = readerFields(r).filter((f) => f.role === 'culture');
  if (!cultures.length) { out[r.slug!] = { title: r.synthesized_output.title, entries: [] }; continue; }
  const topic = `${r.synthesized_output.title}${r.synthesized_output.subtitle ? `: ${r.synthesized_output.subtitle}` : ''}${r.driving_question ? `\nDriving question: ${r.driving_question}` : ''}`;
  const items = cultures.map((f, i) => ({ id: `c${i + 1}`, name: f.culture ?? f.where, text: clip(f.text, 500), path: f.path, cited: citations(f.text).length > 0 }));
  // Internal labels ("journalistic", "mainstream_academic") are not cultures: decided by code, not asked.
  const labels = new Set(items.filter((i) => !realTraditions([i.name]).length).map((i) => i.id));
  const asked = await classifyCultures(ask, topic, items.filter((i) => !labels.has(i.id)));
  const res = [...asked, ...[...labels].map((id) => ({ id, kind: 'not_a_culture' as const, reason: 'An internal source label, not a culture.' }))];
  out[r.slug!] = { title: r.synthesized_output.title, entries: items.map((i) => ({ name: i.name, path: i.path, cited: i.cited, ...res.find((x) => x.id === i.id) })) };
  const core = (out[r.slug!] as { entries: { kind: string }[] }).entries.filter((e) => e.kind === 'core').length;
  console.error(`${r.slug}: ${items.length} entries, ${core} core`);
}
writeFileSync('.gate/core.json', JSON.stringify(out, null, 1));
