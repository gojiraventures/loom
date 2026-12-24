/**
 * Checks proposed replacement links before they go on a page: is the page at
 * the link the cited work (or an official page for it)? Same reader and
 * identity check as the gate. Read-only; writes the result to stdout as JSON.
 *
 *   npx tsx --env-file=.env.local scripts/gate/verify-links.mts <links.json>
 * links.json: [{ slug, n, title, author?, year?, url, note? }]
 */
import { readFileSync } from 'node:fs';
import { answerStore } from '../../src/lib/gate/answers';
import { askOpenAI, CHECKER_MODEL, checkSupport } from '../../src/lib/gate/checker';
import { pageShowsCitation } from '../../src/lib/gate/gate';
import { cachedFetcher } from '../../src/lib/gate/source-text';

const links = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { slug: string; n: number; title: string; author?: string; year?: number; url: string; note?: string }[];
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;
const fetchSource = cachedFetcher('.gate/cache', 24 * 30);
const out = [];
for (const l of links) {
  const st = await fetchSource(l.url);
  if (!st.text) { out.push({ ...l, ok: false, readable: false, why: st.why_unreadable }); continue; }
  const shows = pageShowsCitation(l.title, `${st.title ?? ''} ${st.text}`);
  const res = await checkSupport(ask, { n: l.n, title: l.title, author: l.author, year: l.year }, `${st.title ?? ''}\n${st.text.slice(0, 1500)}`, [], st.text);
  out.push({ ...l, ok: res.identity === 'match' && shows, readable: true, page_title: st.title, identity: res.identity, why: res.identity_reason, page_shows_title: shows });
  console.error(`${res.identity === 'match' && shows ? 'OK  ' : 'FAIL'} ${l.slug.slice(0, 10)} [${l.n}] ${l.title.slice(0, 50)} -> ${res.identity}: ${res.identity_reason.slice(0, 110)}`);
}
console.log(JSON.stringify(out, null, 1));
