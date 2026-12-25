import { readFileSync } from 'node:fs';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { readerFields } from '../../src/lib/gate/fields';
import { orphanQuestions, sourceDetailConflicts, unmatchedNames } from '../../src/lib/gate/consistency';
const plans = JSON.parse(readFileSync('.gate/hides-preview.json','utf8'));
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json','utf8'));
const extras = JSON.parse(readFileSync('.gate/extras.json','utf8'));
const only = process.argv[2];
let a = 0, b = 0, c = 0;
for (const r of reports) {
  if (only && !r.slug.startsWith(only)) continue;
  const p = plans[r.slug];
  const shown = p ? applyHides(applyEdits(r, p.edits), p.hides) : r;
  const fields = readerFields(shown);
  const cards = (extras.entities[r.slug] ?? []).filter((e: any) => !(p?.hide_entities ?? []).includes(e.slug)).map((e: any) => ({ where: `Card: ${e.name}`, subject: e.name, text: `${e.context ?? ''} ${e.bio ?? ''}` }));
  const qs = fields.filter((f) => /^Open question/.test(f.where)).map((f) => ({ where: f.where, path: f.path, text: f.text }));
  const body = fields.filter((f) => !/^Open question/.test(f.where)).map((f) => f.text).join(' ');
  for (const x of sourceDetailConflicts(shown.synthesized_output.sources ?? [], [...fields.map((f) => ({ where: f.where, path: f.path, text: f.text })), ...cards])) { a++; console.log(`SRC  ${r.slug.slice(0, 28)} ${x.where}: ${x.reason}`); }
  for (const x of orphanQuestions(r, shown, body, qs)) { b++; console.log(`OQ   ${r.slug.slice(0, 28)} ${x.where}: ${x.reason}`); }
  if (only) for (const x of unmatchedNames(body, qs)) { c++; console.log(`note ${r.slug.slice(0, 28)} ${x.where}: ${x.reason}`); }
}
console.log({ source_mismatch: a, orphan_question: b, notes: c });
