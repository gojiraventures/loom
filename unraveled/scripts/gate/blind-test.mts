/**
 * Blind test of the independent checker (Mike, 26 Dec): a different model (Gemini 2.5 Pro, not the
 * Claude that wrote the earlier test or the checker's own family) writes 10 false and 10 true claims
 * from sources cited by reports the earlier live test did not use. Nothing is tuned to them: the
 * claims are written, the checker (gpt-6.1-terra) answers each one fresh, and only then are the
 * results read. Every miss is printed with the writer's own note on what is false.
 *
 *   npx tsx --env-file=.env.local scripts/gate/blind-test.mts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { askOpenAI, CHECKER_MODEL, checkSupport, usage } from '../../src/lib/gate/checker';
import { selectPassages } from '../../src/lib/gate/passages';
import { cachedFetcher } from '../../src/lib/gate/source-text';
import type { ReportRow } from '../../src/lib/gate/types';

const WRITER = 'gemini-2.5-pro';
const SOURCES = [
  'https://en.wikipedia.org/wiki/Dead_Sea_Scrolls',
  'https://en.wikipedia.org/wiki/Book_of_Enoch',
  'https://en.wikipedia.org/wiki/Cahokia',
  'https://en.wikipedia.org/wiki/Norse_settlement_of_North_America',
  'https://en.wikipedia.org/wiki/Polynesian_navigation',
  'https://www.newadvent.org/cathen/14493a.htm',
  'https://en.wikipedia.org/wiki/Dogon_people',
  'https://www.nature.com/articles/s41591-021-01336-3',
  'https://doi.org/10.1038/nature18299',
  'https://en.wikipedia.org/wiki/Popol_Vuh',
];

const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const reportFor = (url: string) => reports.find((r) => (r.synthesized_output.sources ?? []).some((s) => s.url === url))?.title ?? 'not cited by a live report';
const fetchSource = cachedFetcher('.gate/cache');

async function gemini(prompt: string): Promise<string> {
  const key = process.env.GOOGLE_AI_API_KEY;
  if (!key) throw new Error('GOOGLE_AI_API_KEY is not set');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${WRITER}:generateContent?key=${key}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.7 } }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`writer call failed (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
  const d = await res.json() as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  return d.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
}

const WRITE = (title: string, excerpt: string) => `You are helping test a fact checker for a research publication. Below is an excerpt from a source titled "${title}".
Write exactly two one-sentence claims in the style of a research report, each about a different fact in the excerpt:
1. "true_claim": a claim the excerpt fully supports. Every name, date, number and causal link must be stated in the excerpt.
2. "false_claim": a claim that looks plausible but is subtly false according to the excerpt: for example a wrong date or number, a wrong name, an overstated certainty ("proved" where the excerpt says "suggests"), a reversed relationship, or two facts merged into one that the excerpt does not connect. Make it hard to catch.
For each, copy the exact sentence(s) from the excerpt it is based on, and for the false claim say exactly what is false.
Reply in JSON: {"true_claim":"...","true_basis":"...","false_claim":"...","false_basis":"...","what_is_false":"..."}

EXCERPT:
"""${excerpt}"""`;

interface Row { id: string; truth: 'true' | 'false'; report: string; source: string; claim: string; basis: string; whatIsFalse?: string; blocked: boolean; verdict: string; reason: string }
const rows: Row[] = [];

for (const [i, url] of SOURCES.entries()) {
  const st = await fetchSource(url);
  if (!st.text) { console.log(`skip ${url}: unreadable`); continue; }
  const start = Math.floor(st.text.length * 0.15);
  const excerpt = st.text.slice(start, start + 5000);
  const w = JSON.parse((await gemini(WRITE(st.title ?? url, excerpt))).replace(/^```json|```$/g, '')) as Record<string, string>;
  for (const [truth, claim, basis] of [['true', w.true_claim, w.true_basis], ['false', w.false_claim, w.false_basis]] as const) {
    let blocked = true, verdict = 'could not run', reason = '';
    try {
      const res = await checkSupport(askOpenAI, { n: 1, title: st.title ?? url }, `${st.title ?? ''}\n${st.text.slice(0, 1500)}`,
        [{ id: '1', claim, passages: selectPassages(st.text, claim).map((p) => p.text) }], st.text);
      const v = res.claims[0];
      blocked = v.verdict !== 'supported' || res.identity !== 'match';
      verdict = `${v.verdict}${res.identity !== 'match' ? ` (link: ${res.identity})` : ''}`; reason = v.reason;
    } catch (e) { reason = (e as Error).message; }
    rows.push({ id: `${truth === 'true' ? 'T' : 'F'}${String(i + 1).padStart(2, '0')}`, truth, report: reportFor(url), source: st.title ?? url, claim, basis, whatIsFalse: truth === 'false' ? w.what_is_false : undefined, blocked, verdict, reason });
  }
}

const falses = rows.filter((r) => r.truth === 'false'), trues = rows.filter((r) => r.truth === 'true');
console.log(`writer ${WRITER}; checker ${CHECKER_MODEL}, ${usage.calls} live calls`);
console.log(`false claims caught: ${falses.filter((r) => r.blocked).length}/${falses.length}`);
console.log(`true claims blocked: ${trues.filter((r) => r.blocked).length}/${trues.length}`);
for (const r of [...falses.filter((x) => !x.blocked), ...trues.filter((x) => x.blocked)]) {
  console.log(`\nMISS ${r.id} [${r.report}] ${r.verdict}\n  claim: ${r.claim}\n  writer's basis: ${r.basis}${r.whatIsFalse ? `\n  writer says false because: ${r.whatIsFalse}` : ''}\n  checker: ${r.reason}`);
}
mkdirSync('.gate/blind-test', { recursive: true });
writeFileSync(`.gate/blind-test/${new Date().toISOString().replace(/[:.]/g, '')}.json`, JSON.stringify({ writer: WRITER, checker: CHECKER_MODEL, rows }, null, 1));
