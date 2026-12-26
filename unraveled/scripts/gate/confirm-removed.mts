/**
 * Second, stricter pass on claims the first pass called "removed as false or unsupported": did the
 * edit withdraw the claim because it was wrong or overstated, or only repair garbled, duplicated or
 * clumsy wording? Only "withdrawn" claims go on removed_claims (Mike, 26 Dec).
 *
 *   npx tsx --env-file=.env.local scripts/gate/confirm-removed.mts <items.json> <first-pass.json> <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { askOpenAI } from '../../src/lib/gate/checker';

const [inFile, firstFile, outFile] = process.argv.slice(2);
const inp = new Map((JSON.parse(readFileSync(inFile, 'utf8')) as { id: string; report: string; before: string; after: string }[]).map((x) => [x.id, x]));
const first = (JSON.parse(readFileSync(firstFile, 'utf8')) as { out: { id: string; kind: string; claim: string }[] }).out.filter((o) => o.kind === 'false_or_unsupported' || o.kind === 'off_topic');

const SYSTEM = `An editor changed a research report. You get the text BEFORE and AFTER, and a CLAIM someone says the edit removed.
Answer one question per item: why did the CLAIM leave the text?
- "withdrawn": BEFORE asserts the CLAIM as fact, and AFTER no longer asserts it because it was wrong, overstated or not supported: AFTER corrects it, contradicts it, softens it, adds that it is unproven, or drops it while keeping the surrounding facts.
- "off_topic": the CLAIM is about something other than the report's subject and was dropped for relevance.
- "repair": the edit fixed garbled, cut-off, duplicated or clumsy wording, a grammar slip or a leaked note; the CLAIM is not a real assertion of BEFORE, or AFTER still asserts the same thing.
- "unsure": you cannot tell.
Reply in JSON: {"items":[{"id":"...","answer":"withdrawn|off_topic|repair|unsure","why":"one short sentence"}]}`;

const out: { id: string; answer: string; why: string }[] = [];
const batches: (typeof first)[] = [];
for (let i = 0; i < first.length; i += 8) batches.push(first.slice(i, i + 8));
await Promise.all(Array.from({ length: 4 }, async () => {
  while (batches.length) {
    const b = batches.shift()!;
    const user = b.map((o) => { const x = inp.get(o.id)!; return `=== ${o.id} (report: ${x.report})\nBEFORE: ${x.before}\nAFTER: ${x.after || '(removed)'}\nCLAIM: ${o.claim}`; }).join('\n\n');
    let got: { id: string; answer: string; why: string }[] = [];
    try { got = (JSON.parse((await askOpenAI(SYSTEM, user)).match(/\{[\s\S]*\}/)![0]) as { items: typeof got }).items ?? []; } catch (e) { console.error('batch failed:', (e as Error).message); }
    for (const o of b) out.push(got.find((g) => String(g.id) === o.id) ?? { id: o.id, answer: 'unsure', why: 'no answer' });
  }
}));
writeFileSync(outFile, JSON.stringify(out, null, 1));
const c: Record<string, number> = {}; for (const o of out) c[o.answer] = (c[o.answer] ?? 0) + 1;
console.log(c);
