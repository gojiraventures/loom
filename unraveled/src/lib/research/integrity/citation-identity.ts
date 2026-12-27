/**
 * Is a cited work the work at its link, and does it exist? (Mike, 27 Dec: invented citations.)
 * Used by the publishing gate (it blocks) and by the report generator (it drops the source before
 * anything cites it), so an invented source is never saved and never published.
 *
 *   - A link with a DOI: the DOI must be registered (Crossref), and the registered title, authors and
 *     year must match the citation. A DOI that is not registered, or that belongs to another work, fails.
 *   - A readable link without a DOI: the page must show the cited title or an author's surname.
 *   - When the registry does not answer, or the page cannot be read, the result is "unchecked":
 *     the gate sends it to Mike for sign-off; it is never a pass.
 */

export interface CitedWork { title?: string | null; author?: string | null; year?: number | string | null; url?: string | null }
export interface RegistryRecord { title: string; families: string[]; year?: number }
/** A registered record, null when the DOI is not registered, 'unavailable' when the registry did not answer. */
export type LookupDoi = (doi: string) => Promise<RegistryRecord | null | 'unavailable'>;
export type IdentityStatus = 'ok' | 'not_found' | 'mismatch' | 'unchecked';

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/<[^>]+>/g, ' ');
const words = (s: string) => norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 3);
/** Share of the main title's words (before any subtitle) found in the other text. */
function cover(title: string, other: string): number {
  const t = words(title.split(':')[0]);
  const set = new Set(words(other));
  return t.length ? t.filter((w) => set.has(w)).length / t.length : 0;
}
const ORG = /\b(university|institute|office|agency|committee|senate|bureau|department|society|press|museum|library|project|wikipedia|anonymous|council|commission|association|foundation|archives?|research|editors?|government|church|corpus)\b/i;
/** Personal surnames named in a citation's author field (organisations and "et al." give none). */
export function surnames(author?: string | null): string[] {
  if (!author || ORG.test(author)) return [];
  return [...new Set(author.split(/;|,| and | & /).flatMap((part) => part.trim().split(/\s+/)
    .filter((w) => /^[A-Z][\p{L}'’-]{1,}$/u.test(w) && !/^(Et|Al|Eds?|Trans|Jr|Sr|Dr|Prof)\.?$/i.test(w) && w.replace(/\./g, '').length > 2))
    .map((w) => norm(w)))];
}

export function doiOf(url?: string | null): string | null {
  if (!url) return null;
  let u = url;
  try { u = decodeURIComponent(url); } catch { /* keep as is */ }
  const m = u.match(/\b(10\.\d{4,9}\/[^\s?#"<>]+)/);
  return m ? m[1].replace(/\/(full|abstract|pdf|epdf|fulltext)$/i, '').replace(/\.pdf$/i, '').replace(/[.,;)]+$/, '') : null;
}

/** What differs between a citation and the registered record (empty when they match). */
export function compareWithRecord(cite: CitedWork, rec: RegistryRecord): string[] {
  const out: string[] = [];
  const title = cite.title ?? '';
  if (title && !(cover(title, rec.title) >= 0.6 || cover(rec.title, title) >= 0.6)) out.push(`the registered title is "${rec.title.slice(0, 120)}"`);
  const names = surnames(cite.author);
  if (names.length && rec.families.length && !names.some((n) => rec.families.some((f) => norm(f) === n))) out.push(`the registered authors are ${rec.families.slice(0, 3).join(', ')}`);
  const y = Number(cite.year);
  if (Number.isFinite(y) && y > 1800 && rec.year && Math.abs(y - rec.year) > 1) out.push(`the registered year is ${rec.year}`);
  return out;
}

export async function checkCitationIdentity(cite: CitedWork, opts: { lookupDoi: LookupDoi; pageText?: string | null; pageTitle?: string | null }): Promise<{ status: IdentityStatus; reason: string }> {
  const doi = doiOf(cite.url);
  if (doi) {
    const rec = await opts.lookupDoi(doi).catch(() => 'unavailable' as const);
    if (rec === 'unavailable') return { status: 'unchecked', reason: `the DOI registry did not answer for ${doi}` };
    if (!rec) return { status: 'not_found', reason: `The DOI ${doi} is not registered: the link points to no published work.` };
    const diff = compareWithRecord(cite, rec);
    return diff.length ? { status: 'mismatch', reason: `The DOI ${doi} belongs to a different work: ${diff.join('; ')}.` } : { status: 'ok', reason: '' };
  }
  if (!opts.pageText) return { status: 'unchecked', reason: 'the page could not be read' };
  const page = `${opts.pageTitle ?? ''} ${opts.pageText}`;
  const names = surnames(cite.author);
  const titleOn = !cite.title || cover(cite.title, page) >= 0.6;
  const authorOn = names.length > 0 && names.some((n) => norm(page).includes(n));
  if (!titleOn && !authorOn) return { status: 'mismatch', reason: `Neither the cited title nor ${names.length ? 'an author' : 'its words'} appears on the page at the link${opts.pageTitle ? ` ("${opts.pageTitle.slice(0, 90)}")` : ''}.` };
  return { status: 'ok', reason: '' };
}

/** Crossref lookup by DOI, remembered for the life of the process. */
const memo = new Map<string, Promise<RegistryRecord | null | 'unavailable'>>();
export const crossrefLookup: LookupDoi = (doi) => {
  const key = doi.toLowerCase();
  if (!memo.has(key)) {
    memo.set(key, (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const r = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, { headers: { 'User-Agent': 'unraveledtruth-citation-check/1.0' }, signal: AbortSignal.timeout(20000) });
          if (r.status === 404) return null;
          if (!r.ok) continue;
          const m = (await r.json() as { message: { title?: string[]; author?: { family?: string; name?: string }[]; issued?: { 'date-parts'?: number[][] } } }).message;
          return { title: m.title?.[0] ?? '', families: (m.author ?? []).map((a) => a.family ?? a.name ?? '').filter(Boolean), year: m.issued?.['date-parts']?.[0]?.[0] };
        } catch { /* retry once */ }
      }
      return 'unavailable';
    })());
  }
  return memo.get(key)!;
};

/**
 * For the report generator: drop any source whose DOI is not registered or belongs to another work,
 * before the prose cites anything, so an invented source is never saved.
 */
export async function removeInventedSources<T extends CitedWork>(sources: T[], lookupDoi: LookupDoi = crossrefLookup): Promise<{ sources: T[]; removed: { title: string | null; reason: string }[] }> {
  const removed: { title: string | null; reason: string }[] = [];
  const kept: T[] = [];
  for (const s of sources) {
    if (!doiOf(s.url)) { kept.push(s); continue; }
    const r = await checkCitationIdentity(s, { lookupDoi });
    if (r.status === 'not_found' || r.status === 'mismatch') removed.push({ title: s.title ?? null, reason: r.reason });
    else kept.push(s);
  }
  return { sources: kept, removed };
}
