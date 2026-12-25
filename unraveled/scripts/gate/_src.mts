import { readFileSync } from 'node:fs';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { readerFields } from '../../src/lib/gate/fields';
const plans = JSON.parse(readFileSync('.gate/hides-preview.json','utf8'));
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json','utf8'));
const extras = JSON.parse(readFileSync('.gate/extras.json','utf8'));
const surnames = (a: string) => [...a.matchAll(/([A-Z][a-z'’-]{2,})(?=\s*(?:,|and|&|$|\(|\s+with|\s+et))/g)].map((m) => m[1]).filter((s) => !/^(And|With|The|Translator|Editor|Department|University|Press|Agency|Central|Intelligence|Senate|National|Foundation|Association|Museum|Library|Society|Institute|Committee|Office|Government|Council)$/.test(s));
let n = 0;
for (const r of reports) {
  const p = plans[r.slug];
  const shown = p ? applyHides(applyEdits(r, p.edits), p.hides) : r;
  const places = [...readerFields(shown).map((f) => ({ where: f.where, text: f.text })), ...(extras.entities[r.slug] ?? []).filter((e: any) => !(p?.hide_entities ?? []).includes(e.slug)).map((e: any) => ({ where: `Card ${e.slug}`, text: `${e.context ?? ''} ${e.bio ?? ''}` }))];
  const srcs = shown.synthesized_output.sources ?? [];
  // A: the same work listed twice with different details
  const byTitle = new Map<string, any[]>();
  srcs.forEach((s: any, i: number) => { const k = (s.title ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(' ').slice(0, 8).join(' '); if (k.length > 15) byTitle.set(k, [...(byTitle.get(k) ?? []), { ...s, n: i + 1 }]); });
  for (const [k, list] of byTitle) if (list.length > 1) { const ys = new Set(list.map((s) => s.year)); const as = new Set(list.map((s) => s.author)); if (ys.size > 1 || as.size > 1) { n++; console.log(`${r.slug.slice(0, 28)} LIST: "${k}" listed as ${list.map((s) => `[${s.n}] ${s.author} ${s.year}`).join(' / ')}`); } }
  // B: prose or a card cites a listed work with another year or journal
  srcs.forEach((s: any, i: number) => {
    if (!s.author || !s.year) return;
    const sn = surnames(s.author); if (!sn.length) return;
    const lead = sn[0];
    for (const pl of places) for (const sent of pl.text.split(/(?<=[.!?])\s+/)) {
      if (!new RegExp(`\\b${lead}\\b`).test(sent)) continue;
      if (sn[1] && !new RegExp(`\\b${sn[1]}\\b`).test(sent) && !/et al/.test(sent)) continue;
      const m = sent.match(new RegExp(`${lead}[^.()]{0,40}?[,(]\\s*(?:[A-Z][\\w ]+,\\s*)?((?:1[5-9]|20)\\d\\d)\\)?|((?:1[5-9]|20)\\d\\d)\\s+(?:[A-Z][\\w ]+\\s+)?(?:study|paper|article)`));
      const yr = m ? Number(m[1] ?? m[2]) : null;
      const jm = sent.match(/(Journal of [A-Z][A-Za-z ]+?|[A-Z][a-z]+ Geographer|Nature|Science)(?= study| paper|,|\)| \d)/);
      const journal = (s.page_or_section ?? '') + ' ' + (s.title ?? '');
      const badY = yr && yr !== s.year; const badJ = jm && !journal.includes(jm[1]) && s.source_type === 'journal';
      if (badY || badJ) { n++; console.log(`${r.slug.slice(0, 28)} [${i + 1}] ${s.author} ${s.year} ${s.page_or_section ?? ''} — ${pl.where}: ${badY ? `year ${yr}` : ''} ${badJ ? `journal ${jm![1]}` : ''} :: ${sent.slice(0, 140)}`); }
    }
  });
}
console.log(n);
