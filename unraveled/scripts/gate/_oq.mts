import { readFileSync } from 'node:fs';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { readerFields } from '../../src/lib/gate/fields';
const plans = JSON.parse(readFileSync('.gate/hides-preview.json','utf8'));
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json','utf8'));
let n = 0;
for (const r of reports) {
  const p = plans[r.slug];
  const shown = p ? applyHides(applyEdits(r, p.edits), p.hides) : r;
  const fields = readerFields(shown);
  const bodyText = fields.filter((f) => !/^Open question/.test(f.where)).map((f) => f.text).join(' ').toLowerCase();
  const shownCultures = Object.keys(shown.synthesized_output.how_cultures_describe ?? {});
  const hiddenCultures = Object.keys(r.synthesized_output.how_cultures_describe ?? {}).filter((c) => !shownCultures.includes(c)).map((c) => c.replace(/\s*\(.*\)$/, ''));
  for (const f of fields.filter((f) => /^Open question/.test(f.where))) {
    const why: string[] = [];
    // proper names: capitalised words not at sentence start
    const names = [...f.text.matchAll(/(?<=[a-z,;:] )([A-Z][a-zA-Z'-]{3,}(?: [A-Z][a-zA-Z'-]+)*)/g)].map((m) => m[1]);
    const missing = [...new Set(names)].filter((nm) => !bodyText.includes(nm.toLowerCase()));
    if (missing.length) why.push(`names not on the page: ${missing.join(', ')}`);
    const hc = hiddenCultures.filter((c) => c.length > 3 && new RegExp(`\\b${c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(f.text));
    if (hc.length) why.push(`hidden cultures: ${hc.join(', ')}`);
    if (/\bindigenous\b|oral traditions?\b/i.test(f.text) && !shownCultures.length) why.push('indigenous/oral topic but no culture entries shown');
    if (why.length) { n++; console.log(`${r.slug.slice(0, 30)} ${f.where}: ${why.join('; ')}`); }
  }
}
console.log(n);
