/**
 * For hidden culture entries: read a candidate source first, then check every
 * sentence of the entry against it (Mike's rule: never prop a sentence up with a
 * citation; read the source, keep what it states, cut or rewrite the rest).
 * Read-only. Writes .gate/verify-<slug>.json.
 *
 *   npx tsx --env-file=.env.local scripts/gate/verify-entries.mts <plan.json>
 * plan.json: { slug, entries: [{ name, sources: [{ n?, title, author?, year?, url }] }] }
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { answerStore } from '../../src/lib/gate/answers';
import { askOpenAI, CHECKER_MODEL, checkSupport } from '../../src/lib/gate/checker';
import { selectPassages } from '../../src/lib/gate/passages';
import { abstractOnly, cachedFetcher } from '../../src/lib/gate/source-text';
import { pageShowsCitation } from '../../src/lib/gate/gate';
import { sentences } from '../../src/lib/gate/text';
import type { ReportRow } from '../../src/lib/gate/types';

const plan = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { slug: string; entries: { name: string; text?: string; sources: { n?: number; title: string; author?: string; year?: number; url: string }[] }[] };
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const r = reports.find((x) => x.slug === plan.slug)!;
const ask = answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask;
const fetchSource = cachedFetcher('.gate/cache', 24 * 30);
const out = [];
for (const e of plan.entries) {
  const text = (e.text ?? r.synthesized_output.how_cultures_describe[e.name]).replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '');
  const ss = sentences(text);
  type Checked = (typeof e.sources)[number] & { readable: boolean; why?: string; identity?: string; identity_reason?: string; page_shows_work?: boolean; chars?: number; sentences?: { sentence: string; verdict: string; reason: string }[] };
  const bySource: Checked[] = [];
  for (const s of e.sources) {
    const st = await fetchSource(s.url);
    if (!st.text) { bySource.push({ ...s, readable: false, why: st.why_unreadable }); continue; }
    const shows = pageShowsCitation(s.title, `${st.title ?? ''} ${st.text}`);
    const res = await checkSupport(ask, { n: s.n ?? 0, title: s.title, author: s.author, year: s.year, abstract_only: abstractOnly(st.text) },
      `${st.title ?? ''}\n${st.text.slice(0, 1500)}`, ss.map((c, i) => ({ id: String(i + 1), claim: c, passages: selectPassages(st.text!, c).map((p) => p.text) })), st.text);
    bySource.push({ ...s, readable: true, page_shows_work: shows, identity: res.identity, identity_reason: res.identity_reason, chars: st.text.length,
      sentences: res.claims.map((c, i) => ({ sentence: ss[i], verdict: c.verdict, reason: c.reason })) });
  }
  // A sentence is kept if any source supports it.
  const keep = ss.map((c, i) => ({ sentence: c, supported_by: bySource.filter((b) => b.readable && b.identity === 'match' && b.sentences?.[i]?.verdict === 'supported').map((b) => b.n ?? b.title) }));
  out.push({ name: e.name, sentences: ss.length, supported: keep.filter((k) => k.supported_by.length).length, keep, sources: bySource });
  console.error(`${e.name}: ${keep.filter((k) => k.supported_by.length).length}/${ss.length} sentences supported`);
}
writeFileSync(process.argv[3] ?? `.gate/verify-${plan.slug}.json`, JSON.stringify(out, null, 1));
