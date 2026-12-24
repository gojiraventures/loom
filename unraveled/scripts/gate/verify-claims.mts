/**
 * Checks proposed new or rewritten sentences against the source each one cites,
 * before they go into a report. Read-only.
 *
 *   npx tsx --env-file=.env.local scripts/gate/verify-claims.mts <claims.json>
 * claims.json: { sources: { [key]: { n, title, author?, year?, url } }, claims: [{ id, src, claim }] }
 */
import { readFileSync } from 'node:fs';
import { answerStore } from '../../src/lib/gate/answers';
import { askOpenAI, CHECKER_MODEL, checkSupport } from '../../src/lib/gate/checker';
import { selectPassages } from '../../src/lib/gate/passages';
import { cachedFetcher } from '../../src/lib/gate/source-text';

const plan = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { sources: Record<string, { n: number; title: string; author?: string; year?: number; url: string }>; claims: { id: string; src: string; claim: string }[] };
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;
const fetchSource = cachedFetcher('.gate/cache', 24 * 30);
const out = [];
for (const [key, s] of Object.entries(plan.sources)) {
  const st = await fetchSource(s.url);
  const mine = plan.claims.filter((c) => c.src === key);
  if (!st.text) { for (const c of mine) out.push({ ...c, verdict: 'unsure', reason: `source unreadable: ${st.why_unreadable}` }); continue; }
  const res = await checkSupport(ask, s, `${st.title ?? ''}\n${st.text.slice(0, 1500)}`, mine.map((c) => ({ id: c.id, claim: c.claim, passages: selectPassages(st.text!, c.claim).map((p) => p.text) })), st.text);
  for (const c of mine) { const v = res.claims.find((x) => x.id === c.id)!; out.push({ ...c, verdict: v.verdict, reason: v.reason }); }
}
for (const o of out) console.error(`${o.verdict === 'supported' ? 'OK  ' : 'FAIL'} ${o.id}: ${o.verdict} — ${o.reason.slice(0, 160)}`);
console.log(JSON.stringify(out, null, 1));
