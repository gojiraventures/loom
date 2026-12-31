/**
 * Fetches the actual text of a cited source, so the independent checker reads
 * the source itself and never the writer's summary of it (the `annotation`
 * field on a source is the writer's words and is never used here).
 *
 * HTML and PDF are read directly. When a site blocks automated readers, the
 * latest Internet Archive copy is tried. Anything still unreadable is reported
 * as unreadable, never guessed.
 * R130 1: when given, two more readers are tried last: a browser for a page that loaded but is an empty shell
 * (built by script; never for a site that refused us, and a bot check stays a closed door), and a DOI's own
 * Crossref and OpenAlex record and abstract.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyStatus, type LinkVerdict } from '@/lib/research/integrity/link-health';
import { isBotWall } from '@/lib/research/integrity/source-verify';
import { ARCHIVE_NOT_READABLE, MAX_CHARS, NO_ARCHIVE } from './fetch-notes';

export interface SourceText {
  url: string;
  /** Resolution of the cited URL itself (what a reader clicking it gets). */
  status: number;
  verdict: LinkVerdict;
  /** Readable text, if any (from the URL or its archived copy). */
  text: string | null;
  title: string | null;
  via: 'direct' | 'archive' | 'browser' | 'record' | null;
  /** The source was longer than the fetcher keeps: only the first MAX_CHARS characters were read (R87 6). */
  cut?: boolean;
  /** Why there is no text, in plain English. */
  why_unreadable?: string;
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
// R86 1: long books were cut at 400,000 characters, so the checker never saw most of Frazer, Legge, Mooney or
// Eggeling. The excerpts it is shown stay the same size; only the search covers the whole text.
// (MAX_CHARS, 3,000,000, lives in fetch-notes.ts so the gate can name it without importing this file.)

function decode(s: string): string {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** Visible text of an HTML page, keeping paragraph breaks. Exported for tests. */
export function htmlToText(html: string): { title: string | null; text: string } {
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const body = html
    .replace(/<head\b[\s\S]*?<\/head>/i, ' ')
    // An article's own header holds its title and standfirst (R86 1: TheTorah's lead was lost); only site headers go.
    .replace(/<article\b[\s\S]*?<\/article>/gi, (a) => a.replace(/<(\/?)header\b/gi, '<$1div'))
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|aside)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|blockquote|section|article)>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const text = decode(body).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1).join('\n');
  return { title: title ? decode(title).replace(/\s+/g, ' ').trim() : null, text };
}

async function pdfToText(buf: ArrayBuffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: true });
  return (Array.isArray(text) ? text.join('\n') : text).replace(/[ \t]+/g, ' ');
}

type Got = { status: number; title: string | null; text: string | null; note?: string; finalUrl?: string; raw?: string; cut?: boolean };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function get(url: string, hops = 0, cookie = ''): Promise<Got> {
  try {
    let res: Response | null = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': UA, Accept: 'text/html,application/pdf;q=0.9,*/*;q=0.8', ...(cookie ? { Cookie: cookie } : {}) } });
      // The Internet Archive rate-limits bursts; wait and retry rather than call it unreadable.
      if (res.status === 429 && /archive\.org/.test(url)) { await sleep(5000 * 2 ** attempt); continue; }
      break;
    }
    if (!res || !res.ok) return { status: res?.status ?? 0, title: null, text: null };
    const ct = res.headers.get('content-type') ?? '';
    if (/pdf/i.test(ct) || /\.pdf($|\?)/i.test(res.url)) {
      const text = await pdfToText(await res.arrayBuffer());
      return { status: res.status, title: null, text: text.trim() ? text.slice(0, MAX_CHARS) : null, note: text.trim() ? undefined : 'the PDF is a scanned image with no text layer', finalUrl: res.url, cut: text.length > MAX_CHARS };
    }
    if (!/html|text\/plain|xml/i.test(ct)) return { status: res.status, title: null, text: null, note: `it is a file type the checker cannot read (${ct || 'unknown'})` };
    const whole = await res.text();
    const raw = whole.slice(0, MAX_CHARS);
    const { title, text } = /html|xml/i.test(ct) ? htmlToText(raw) : { title: null, text: raw };

    // Thin pages that point at the real document: meta refresh, publisher redirect, or the paper's PDF.
    if (hops < 3 && text.length < 3000) {
      const setCookie = res.headers.getSetCookie?.().map((c) => c.split(';')[0]).join('; ') ?? '';
      const next = nextHop(raw, res.url);
      if (next) {
        const g = await get(next, hops + 1, [cookie, setCookie].filter(Boolean).join('; '));
        if (g.text && g.text.length > text.length) return g;
      }
    }
    if (isBotWall(title, text)) return { status: res.status, title, text: null, note: 'the site served a bot check instead of the page' };
    return { status: res.status, title, text: text.slice(0, MAX_CHARS), finalUrl: res.url, cut: whole.length > MAX_CHARS || text.length > MAX_CHARS };
  } catch (e) {
    return { status: 0, title: null, text: null, note: e instanceof Error ? e.message.slice(0, 80) : 'network error' };
  }
}

/** Where a thin landing page says the content really is. Exported for tests. */
export function nextHop(html: string, base: string): string | null {
  const abs = (u: string) => { try { return new URL(decode(u), base).toString(); } catch { return null; } };
  const pdfMeta = html.match(/<meta[^>]+name=["']citation_pdf_url["'][^>]+content=["']([^"']+)["']/i)?.[1];
  if (pdfMeta) return abs(pdfMeta);
  const redirectInput = html.match(/name=["']redirectURL["'][^>]*value=["']([^"']+)["']/i)?.[1];
  if (redirectInput) return abs(decodeURIComponent(redirectInput));
  const refresh = html.match(/http-equiv=["']refresh["'][^>]*content=["']\s*\d+\s*;\s*url=['"]?([^'">]+)/i)?.[1];
  if (refresh) return abs(refresh);
  // A document page with exactly one PDF of the document (e.g. CIA Reading Room).
  const pdfs = [...new Set([...html.matchAll(/href=["']([^"']+\.pdf)["']/gi)].map((m) => m[1]))];
  if (pdfs.length === 1) return abs(pdfs[0]);
  return null;
}

/** The Internet Archive rate-limits hard: at most two archive calls at a time. */
let archiveSlots = 2;
const archiveWaiters: (() => void)[] = [];
async function withArchiveSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (archiveSlots > 0) archiveSlots--; else await new Promise<void>((r) => archiveWaiters.push(r));
  try { return await fn(); } finally { const w = archiveWaiters.shift(); if (w) w(); else archiveSlots++; }
}

async function archived(url: string): Promise<string | null> {
  return withArchiveSlot(() => archivedUnlimited(url));
}

async function archivedUnlimited(url: string): Promise<string | null> {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`https://archive.org/wayback/available?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(20_000) });
      if (res.status === 429) { await sleep(5000 * 2 ** attempt); continue; }
      const d = (await res.json()) as { archived_snapshots?: { closest?: { available?: boolean; url?: string } } };
      const snap = d.archived_snapshots?.closest;
      return snap?.available && snap.url ? snap.url.replace(/^http:/, 'https:').replace(/\/web\/(\d+)\//, '/web/$1id_/') : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Minimum text for a page to count as readable (catalog stubs and empty shells are not). */
const MIN_TEXT = 400;

/** R130 1: readers tried after the page and its archive copy. */
export interface MoreReaders {
  /** The page as a browser shows it, after its scripts have run. */
  browser?: (url: string) => Promise<{ title: string | null; text: string } | null>;
  /** A DOI's own record and abstract, as text (more-reading.ts doiRecord). */
  record?: (doi: string) => Promise<string | null>;
}
const doiIn = (url: string) => { try { return decodeURIComponent(url).match(/\b(10\.\d{4,9}\/[^\s?#]+)/)?.[1] ?? null; } catch { return null; } };

export async function fetchSourceText(url: string, more: MoreReaders = {}): Promise<SourceText> {
  const first = await get(url);
  const verdict = classifyStatus(first.status);
  const base = { url, status: first.status, verdict };
  if (first.text && first.text.length >= MIN_TEXT) return { ...base, text: first.text, title: first.title, via: 'direct', ...(first.cut ? { cut: true } : {}) };

  // Not readable directly: try the archived copy (it does not change the link verdict).
  const snap = await archived(url);
  if (snap) {
    const a = await withArchiveSlot(() => get(snap));
    if (a.text && a.text.length >= MIN_TEXT) return { ...base, text: a.text, title: a.title, via: 'archive', ...(a.cut ? { cut: true } : {}) };
  }
  // R130 1: a page that loaded but is an empty shell is read with a browser; a bot check stays a closed door.
  let botWall = false;
  if (more.browser && first.status >= 200 && first.status < 400 && !first.note) {
    const b = await more.browser(url).catch(() => null);
    if (b && isBotWall(b.title, b.text)) botWall = true;
    else if (b && b.text.trim().length >= MIN_TEXT) return { ...base, text: b.text.slice(0, MAX_CHARS), title: b.title, via: 'browser', ...(b.text.length > MAX_CHARS ? { cut: true } : {}) };
  }
  // R130 1: a DOI's own record and abstract. Short, and it counts only where a quote is found in it.
  const doi = more.record ? doiIn(url) : null;
  if (doi && more.record) {
    const rec = await more.record(doi).catch(() => null);
    if (rec) return { ...base, text: rec, title: first.title, via: 'record' };
  }
  if (botWall) return { ...base, text: null, title: first.title, via: null, why_unreadable: `the site served a bot check instead of the page${snap ? ARCHIVE_NOT_READABLE : NO_ARCHIVE}` };
  const why = verdict === 'dead' ? `the link is broken (HTTP ${first.status})`
    : first.status === 0 ? `the site could not be reached (${first.note ?? 'no response'})`
    : first.note ?? (first.status >= 200 && first.status < 400 ? 'the page has almost no readable text (for example a catalog record, a login page, or a page that needs a browser to load)' : `the site refused access (HTTP ${first.status})`);
  return { ...base, text: null, title: first.title, via: null, why_unreadable: `${why}${snap ? ARCHIVE_NOT_READABLE : NO_ARCHIVE}` };
}

/** Disk cache so repeated gate runs do not refetch every source. */
export function cachedFetcher(dir: string, maxAgeHours = 72, more?: MoreReaders): (url: string) => Promise<SourceText> {
  mkdirSync(dir, { recursive: true });
  const withMore = !!(more?.browser || more?.record);
  return async (url: string) => {
    const file = join(dir, `${createHash('sha256').update(url).digest('hex').slice(0, 32)}.json`);
    if (existsSync(file)) {
      const c = JSON.parse(readFileSync(file, 'utf8')) as SourceText & { fetched_at: string; more_tried?: boolean };
      // R130 1: a source saved as unreadable is tried once more when the new readers are given.
      const retry = withMore && !c.text && !c.more_tried;
      if (!retry && Date.now() - Date.parse(c.fetched_at) < maxAgeHours * 3600_000) return c;
    }
    const s = await fetchSourceText(url, more);
    writeFileSync(file, JSON.stringify({ ...s, fetched_at: new Date().toISOString(), ...(withMore ? { more_tried: true } : {}) }));
    return s;
  };
}

/**
 * A paywalled article page that shows only the abstract (bug BF19: a Nature
 * paper). Absence of a claim there means "can't confirm", not "not supported".
 */
export function abstractOnly(text: string): boolean {
  return /\bAbstract\b/.test(text) && /\b(?:Access options|Buy (?:this )?article|Rent or buy|Purchase (?:this )?article|Get access|Subscribe to (?:this )?journal|Log in to (?:view|read) the full)/i.test(text);
}
