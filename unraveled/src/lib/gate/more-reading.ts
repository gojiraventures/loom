/**
 * R130 1 (Mike chose R130, 31 Dec): the checker reads more, so that nothing goes to Mike only because a door was closed.
 * - doiRecord: a DOI source's own record (Crossref: title, journal, type, abstract; OpenAlex: abstract). It is short,
 *   and like any source it counts only where a sentence's quote is found in it, letter for letter.
 * - readings / applyReadings: a reading record says a named reader read the source in full, with the pages, and that
 *   it supports one exact sentence. No source text is kept (JSTOR's terms). A record counts only for that sentence:
 *   any change to it ends the record. Records exist only if Mike allows them; none are made by this code.
 */
import { existsSync, readFileSync } from 'node:fs';
import type { SoftFail } from './release';

type FetchJSON = (url: string) => Promise<unknown>;

/** The record and abstracts of a DOI, as plain text, or null when neither service knows it. */
export async function doiRecord(doi: string, fetchJSON: FetchJSON): Promise<string | null> {
  const id = encodeURIComponent(doi);
  const [cr, oa] = await Promise.all([
    fetchJSON(`https://api.crossref.org/works/${id}`).catch(() => null) as Promise<{ message?: { title?: string[]; 'container-title'?: string[]; type?: string; abstract?: string } } | null>,
    fetchJSON(`https://api.openalex.org/works/doi:${id}`).catch(() => null) as Promise<{ abstract_inverted_index?: Record<string, number[]> } | null>,
  ]);
  const m = cr?.message;
  const lines: string[] = [];
  if (m?.title?.[0]) lines.push(`Title: ${m.title[0]}`);
  if (m?.['container-title']?.[0]) lines.push(`Journal: ${m['container-title'][0]}`);
  if (m?.type) lines.push(`Type: ${m.type}`);
  if (m?.abstract) lines.push(`Abstract (Crossref): ${m.abstract.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}`);
  const inv = oa?.abstract_inverted_index;
  if (inv && typeof inv === 'object') {
    const words: string[] = [];
    for (const [w, at] of Object.entries(inv)) for (const i of at) words[i] = w;
    const text = words.filter(Boolean).join(' ');
    if (text) lines.push(`Abstract (OpenAlex): ${text}`);
  }
  return lines.length ? `Record of DOI ${doi}\n${lines.join('\n')}` : null;
}

/** `read`: whether the reader read all of the source, or only the passage (R131 3). */
export interface Reading { url: string; sentence: string; read_by: string; read_at: string; pages?: string; read: 'all' | 'passage'; supports: boolean }

/** The reading records in a file; none if there is no file. */
export function readings(file: string): Reading[] {
  if (!existsSync(file)) return [];
  const all = JSON.parse(readFileSync(file, 'utf8')) as Reading[];
  return Array.isArray(all) ? all.filter((r) => r && r.url && r.sentence && r.read_by && r.read_at && (r.read === 'all' || r.read === 'passage') && typeof r.supports === 'boolean') : [];
}

const same = (a: string) => a.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').replace(/\s+/g, ' ').trim();

/**
 * Sign-offs whose exact sentence a named reader read in full and found supported are not sign-offs: they are noted,
 * with who, when and where. A sign-off that also carries a note (such as being close to a removed claim) is left for
 * Mike, since a reading answers only whether the source says it.
 */
export function applyReadings(softFails: SoftFail[], records: Reading[]): { left: SoftFail[]; noted: (SoftFail & { why: string })[] } {
  const left: SoftFail[] = [], noted: (SoftFail & { why: string })[] = [];
  for (const s of softFails) {
    const r = !s.note && records.find((x) => x.supports && x.url === s.url && same(x.sentence) === same(s.claim));
    if (r) noted.push({ ...s, why: r.read === 'all'
      ? `read in full by ${r.read_by} on ${r.read_at}${r.pages ? `, pages ${r.pages}` : ''}: the source supports it`
      : `read the passage${r.pages ? ` (pages ${r.pages})` : ''} by ${r.read_by} on ${r.read_at}: the source supports it` });
    else left.push(s);
  }
  return { left, noted };
}
