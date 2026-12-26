/**
 * Splits everything removed from live reports into claims removed for being false or unsupported
 * (these go on removed_claims and the gate blocks them coming back) and everything else: off-topic
 * material, wording and grammar repairs (Mike, 26 Dec). The independent checker states, for each
 * before/after pair, what the old text claimed that the new text no longer does. Unsure ones go to Mike.
 *
 *   npx tsx --env-file=.env.local scripts/gate/classify-removed.mts <items.json> <out.json>
 * items.json: [{ id, report, before, after }]  (after "" when the text was hidden)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { askOpenAI, CHECKER_MODEL } from '../../src/lib/gate/checker';

interface Item { id: string; report: string; before: string; after: string }
interface Out { id: string; kind: 'false_or_unsupported' | 'off_topic' | 'no_claim_removed' | 'unsure'; claim: string; why: string }
const [inFile, outFile] = process.argv.slice(2);
const items = JSON.parse(readFileSync(inFile, 'utf8')) as Item[];

const SYSTEM = `You review edits made to a research publication. For each item you get the text BEFORE and AFTER an editor changed it (AFTER is empty when the text was removed entirely).
Decide what the edit took out:
- "false_or_unsupported": BEFORE states a factual claim that AFTER withdraws, corrects, contradicts or softens, because it was wrong, overstated, or more certain than the evidence (e.g. "confirmed" became "suggested", a date or number changed, "the same districts" became "not the same districts", a claim was cut).
- "off_topic": BEFORE contains material that is not about the report's subject (an unrelated culture, place or topic), removed for relevance, not for being wrong.
- "no_claim_removed": the change is wording, grammar, tone, voice ("we" to a named source), formatting, a leaked editor note or score, or a citation fix, and every factual claim in BEFORE is still in AFTER.
- "unsure": you cannot tell which of these applies.
For "false_or_unsupported" and "off_topic", state the removed claim as ONE self-contained sentence, close to BEFORE's own words, naming its subject so it can be recognised out of context. Never invent detail.
Reply in JSON: {"items":[{"id":"...","kind":"false_or_unsupported|off_topic|no_claim_removed|unsure","claim":"...","why":"one short sentence"}]}`;

const out: Out[] = [];
const batches: Item[][] = [];
for (let i = 0; i < items.length; i += 8) batches.push(items.slice(i, i + 8));
let done = 0;
await Promise.all(Array.from({ length: 4 }, async () => {
  while (batches.length) {
    const b = batches.shift()!;
    const user = b.map((x) => `=== ${x.id} (report: ${x.report})\nBEFORE: ${x.before}\nAFTER: ${x.after || '(removed)'}`).join('\n\n');
    let got: Out[] = [];
    try { got = (JSON.parse((await askOpenAI(SYSTEM, user)).match(/\{[\s\S]*\}/)![0]) as { items: Out[] }).items ?? []; } catch (e) { console.error('batch failed:', (e as Error).message); }
    for (const x of b) out.push(got.find((g) => String(g.id) === x.id) ?? { id: x.id, kind: 'unsure', claim: '', why: 'the checker did not answer' });
    done += b.length; if (done % 40 < 8) console.log(`${done}/${items.length}`);
  }
}));
writeFileSync(outFile, JSON.stringify({ model: CHECKER_MODEL, out }, null, 1));
const c: Record<string, number> = {}; for (const o of out) c[o.kind] = (c[o.kind] ?? 0) + 1;
console.log(c);
