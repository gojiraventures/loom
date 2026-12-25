import { readFileSync } from 'node:fs';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { readerFields } from '../../src/lib/gate/fields';
const plan = JSON.parse(readFileSync('.gate/hides-preview.json','utf8'));
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json','utf8'));
const [slug, pat] = [process.argv[2], new RegExp(process.argv[3], 'i')];
const r = reports.find((x:any)=>x.slug===slug);
const shown = applyHides(applyEdits(r, plan[slug].edits), plan[slug].hides);
for (const f of readerFields(shown)) for (const s of f.text.split(/(?<=[.!?])\s+/)) if (pat.test(s)) console.log(`[${f.where}] ${s}`);
