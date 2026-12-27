/**
 * Source audit (Mike, 27 Dec): for every source shown on every published report, does the link open,
 * and do its title, author and year match the citation? Sources whose title is not on the page are
 * also looked up in Crossref (the public registry of published works) by title and author; a cited
 * work with no close match there, and no match at its link, may be invented and is listed first.
 * Read only: live versions are read with live_version; nothing is written to the database.
 *
 *   npx tsx --env-file=.env.local scripts/gate/source-audit.mts > audit.txt
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { cleanSourceText, isLandingPage } from '../../src/lib/gate/passages';
import { parsePlan } from '../../src/lib/gate/reader-plan';
import { cachedFetcher } from '../../src/lib/gate/source-text';

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const fetchSource = cachedFetcher('.gate/cache', 24 * 30);
const words = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 3);
/** Share of the title's words found in the text. */
const titleCover = (title: string, text: string) => { const t = words(title), set = new Set(words(text)); return t.length ? t.filter((w) => set.has(w)).length / t.length : 0; };
const surnames = (a?: string | null) => (a ?? '').split(/;|,| and | & /).map((x) => x.trim().split(/\s+/).filter((w) => w.length > 2 && !/^(et|al\.?|eds?\.?|trans\.?)$/i.test(w))).flat().filter((w) => /^[A-Z]/.test(w)).slice(0, 3);

async function crossref(title: string, author?: string | null): Promise<{ best: string; score: number; year?: number; doi?: string } | null> {
  const q = new URLSearchParams({ 'query.bibliographic': `${title} ${author ?? ''}`.slice(0, 300), rows: '3', select: 'title,DOI,issued,author' });
  try {
    const r = await fetch(`https://api.crossref.org/works?${q}`, { headers: { 'User-Agent': 'unraveledtruth-source-audit/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return null;
    const d = await r.json() as { message: { items: { title?: string[]; DOI?: string; issued?: { 'date-parts'?: number[][] } }[] } };
    let best = null as null | { best: string; score: number; year?: number; doi?: string };
    for (const it of d.message.items) {
      const t = it.title?.[0] ?? '';
      const score = Math.min(titleCover(title, t), titleCover(t, title));
      if (!best || score > best.score) best = { best: t, score, year: it.issued?.['date-parts']?.[0]?.[0], doi: it.DOI };
    }
    return best;
  } catch { return null; }
}

const { data: ds } = await db.from('topic_dossiers').select('id, slug').eq('published', true).order('slug');
interface Row { slug: string; n: number; title: string; author: string; year: string; url: string; type: string; problems: string[]; suspect: number; crossref?: string }
const rows: Row[] = [];
for (const d of ds ?? []) {
  const { data: live } = await db.rpc('live_version', { dossier: d.id });
  const plan = parsePlan(live.plan);
  const shown = applyHides(applyEdits(live.report, plan.edits), plan.hides);
  const sources = shown.synthesized_output.sources ?? [];
  for (const [i, s] of sources.entries()) {
    const row: Row = { slug: d.slug, n: i + 1, title: s.title ?? '', author: s.author ?? '', year: String(s.year ?? ''), url: s.url ?? '', type: s.source_type ?? '', problems: [], suspect: 0 };
    let pageText = '', pageTitle = '';
    if (!s.url) row.problems.push('no link');
    else {
      const st = await fetchSource(s.url).catch(() => null);
      if (!st || st.verdict === 'dead') row.problems.push(`link does not open${st?.status ? ` (HTTP ${st.status})` : ''}`);
      else if (!st.text) row.problems.push(`page could not be read (${st.why_unreadable ?? 'unreadable'})`);
      else {
        pageText = cleanSourceText(st.text); pageTitle = st.title ?? '';
        if (isLandingPage(s.url, st.text)) row.problems.push('link is a landing, catalogue or home page');
        const cover = Math.max(titleCover(row.title, pageTitle), titleCover(row.title, pageText.slice(0, 20000)));
        if (cover < 0.6) row.problems.push(`title not on the page (page: "${pageTitle.slice(0, 90)}")`);
        const names = surnames(s.author);
        if (names.length && !names.some((n) => pageText.includes(n))) row.problems.push(`author ${names.join('/')} not on the page`);
        if (s.year && Number(s.year) > 1800 && !pageText.includes(String(s.year))) row.problems.push(`year ${s.year} not on the page`);
      }
    }
    // A title that is not where the link points: is the work real at all?
    if (row.problems.some((p) => p.startsWith('title not on the page') || p.startsWith('link does not open') || p.startsWith('page could not be read')) && ['journal', 'book', 'academic', 'paper', 'report'].some((t) => row.type.includes(t))) {
      const c = await crossref(row.title, row.author);
      if (c) {
        row.crossref = `${c.score >= 0.8 ? 'found' : 'no close match'} in Crossref: "${c.best.slice(0, 100)}"${c.year ? ` (${c.year})` : ''}${c.doi ? ` doi:${c.doi}` : ''}`;
        if (c.score < 0.8) row.suspect = 2;
        else if (c.year && row.year && Math.abs(c.year - Number(row.year)) > 1) row.problems.push(`Crossref year ${c.year}`);
      } else row.crossref = 'Crossref did not answer';
      await new Promise((r) => setTimeout(r, 300));
    }
    if (row.problems.some((p) => p.startsWith('title not on the page')) && row.problems.some((p) => p.startsWith('author'))) row.suspect = Math.max(row.suspect, 1);
    if (row.problems.length) rows.push(row);
  }
  console.error(`${d.slug}: ${sources.length} sources, ${rows.filter((r) => r.slug === d.slug).length} with problems`);
}
rows.sort((a, b) => b.suspect - a.suspect || a.slug.localeCompare(b.slug) || a.n - b.n);
mkdirSync('.gate/source-audit', { recursive: true });
const file = `.gate/source-audit/${new Date().toISOString().replace(/[:.]/g, '')}.json`;
writeFileSync(file, JSON.stringify(rows, null, 1));
for (const r of rows) console.log(`${r.suspect === 2 ? 'POSSIBLY INVENTED' : r.suspect === 1 ? 'CHECK' : '-'}\t${r.slug}\t[${r.n}]\t${r.author} (${r.year}) "${r.title.slice(0, 90)}"\t${r.url}\t${r.problems.join('; ')}${r.crossref ? `\t${r.crossref}` : ''}`);
console.error(`-> ${file}`);
