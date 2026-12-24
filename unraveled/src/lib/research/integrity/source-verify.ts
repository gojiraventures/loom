/**
 * Source verification (Phase 3). For each citation in a report's `sources`, this
 * checks TWO independent things, matching the two root causes:
 *
 *   1. Resolution  — does the URL resolve? (ok | dead | blocked | unknown),
 *      reusing the citation-tuned classifier from link-health.
 *   2. Target match — does the page actually correspond to the cited work? This
 *      is the "guessed link" catcher: a URL can resolve (200) yet point at the
 *      WRONG thing — e.g. a citation to "Genesis 6:1-4" whose URL is the 1983
 *      Genesis *album* Wikipedia page, or Girard's "Battling to the End" pointing
 *      at a generic "/The_End" page. A title-overlap heuristic can't catch those
 *      (both pages literally contain the word "Genesis"), so a small model reads
 *      the page title + opening text and judges match / mismatch / uncertain.
 *
 * Read-only: it reports findings. Humans (or SQL) correct the URLs — this never
 * rewrites content. Cost-aware: the model runs ONLY on links that resolve with
 * readable HTML; dead/blocked/PDF links are classified without a model call.
 */
import { classifyStatus, type LinkVerdict } from './link-health';

export interface SourceCitation {
  url?: string | null;
  title?: string | null;
  author?: string | null;
  page_or_section?: string | null;
  source_type?: string | null;
}

export type TargetMatch = 'match' | 'mismatch' | 'uncertain' | 'not_checked';

export interface SourceCheck {
  url: string;
  status: number;
  resolution: LinkVerdict;
  target_match: TargetMatch;
  page_title: string | null;
  reason: string;
}

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

function decodeEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'").replace(/&nbsp;/g, ' ');
}

/** Page <title> / og:title, decoded and whitespace-collapsed. Exported for tests. */
export function extractTitle(html: string): string | null {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i)
    ?? html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
  if (og) return decodeEntities(og[1]).replace(/\s+/g, ' ').trim();
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return t ? decodeEntities(t[1]).replace(/\s+/g, ' ').trim() : null;
}

/** Visible text snippet (tags/script/style stripped), first ~700 chars. */
export function textSnippet(html: string, max = 700): string {
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities(text).replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Anti-bot / challenge / JS-wall pages served to scrapers. The cited URL is
 *  usually fine — we just can't read it — so these must NOT be called a mismatch. */
const BOT_WALL_RE = /(client challenge|just a moment|not a bot|attention required|access denied|captcha|are you human|human verification|verifying you are|enable javascript|checking your browser|cloudflare|request unsuccessful|verify you are human|security check|unusual traffic|ddos|403 forbidden|access to this page has been denied)/i;

export function isBotWall(title: string | null, snippet: string): boolean {
  const t = `${title ?? ''} ${snippet.slice(0, 300)}`;
  return BOT_WALL_RE.test(t);
}

interface PageMeta { status: number; title: string | null; snippet: string; html: boolean }

async function fetchPageMeta(url: string, timeoutMs = 20_000): Promise<PageMeta> {
  try {
    const res = await fetch(url, {
      method: 'GET', redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': BROWSER_UA },
    });
    const status = res.status;
    if (!(status >= 200 && status < 400)) return { status, title: null, snippet: '', html: false };
    const ct = res.headers.get('content-type') ?? '';
    if (!/html|text\/plain|xml/i.test(ct)) return { status, title: null, snippet: '', html: false }; // PDF/image/etc.
    const body = (await res.text()).slice(0, 300_000);
    return { status, title: extractTitle(body), snippet: textSnippet(body), html: true };
  } catch {
    return { status: 0, title: null, snippet: '', html: false };
  }
}

const MATCH_SYSTEM = `You verify whether a web page is the CORRECT source for a citation. You are given the citation (title, author, section, type) and the page's title and opening text. Decide:
- "match": the page is the cited work, or clearly hosts/contains it.
- "mismatch": the page is about something else entirely (e.g. a citation to the Book of Genesis 6:1-4 whose URL is a music ALBUM named Genesis; a book citation pointing to an unrelated page).
- "uncertain": not enough to tell (anti-bot/login wall, empty, or generic).
Judge on subject identity, not exact wording. Return ONLY JSON: {"verdict":"match"|"mismatch"|"uncertain","reason":"one short clause"}`;

function buildMatchPrompt(cite: SourceCitation, meta: PageMeta): string {
  return `CITATION:
- Title: ${cite.title ?? '(none)'}
- Author: ${cite.author ?? '(none)'}
- Section/page: ${cite.page_or_section ?? '(none)'}
- Type: ${cite.source_type ?? '(none)'}

PAGE AT THE CITED URL:
- Title: ${meta.title ?? '(none)'}
- Opening text: ${meta.snippet || '(none)'}

Does the page correspond to the citation?`;
}

async function matchModel(user: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('OPENAI_API_KEY not set');
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.SOURCE_VERIFY_MODEL ?? 'gpt-4o-mini',
      messages: [{ role: 'system', content: MATCH_SYSTEM }, { role: 'user', content: user }],
      response_format: { type: 'json_object' }, temperature: 0, max_tokens: 200,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}`);
  const d = await res.json() as { choices?: { message?: { content?: string } }[] };
  return d.choices?.[0]?.message?.content ?? '';
}

/** Parse the model's JSON verdict; unknown/garbage → 'uncertain'. Exported for tests. */
export function parseMatch(text: string): TargetMatch {
  try {
    const m = text.match(/\{[\s\S]*\}/);
    const v = (JSON.parse(m ? m[0] : text) as { verdict?: unknown }).verdict;
    return v === 'match' || v === 'mismatch' ? v : 'uncertain';
  } catch {
    return 'uncertain';
  }
}

/** Verify one citation: resolution + (for resolving HTML) target match. */
export async function verifySource(cite: SourceCitation): Promise<SourceCheck> {
  const url = (cite.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) {
    return { url, status: 0, resolution: 'unknown', target_match: 'not_checked', page_title: null, reason: 'missing or non-http url' };
  }
  const meta = await fetchPageMeta(url);
  const resolution = classifyStatus(meta.status);
  if (resolution !== 'ok') {
    return { url, status: meta.status, resolution, target_match: 'not_checked', page_title: meta.title, reason: `resolution=${resolution} (${meta.status})` };
  }
  if (!meta.html || (!meta.title && !meta.snippet)) {
    // Non-HTML (PDF) or unreadable — the link resolves but can't be target-checked here.
    return { url, status: meta.status, resolution, target_match: 'uncertain', page_title: meta.title, reason: 'resolves but no readable HTML to target-check (PDF/JS wall)' };
  }
  if (isBotWall(meta.title, meta.snippet)) {
    // The URL is likely correct; we were just served a challenge page. Not a mismatch.
    return { url, status: meta.status, resolution: 'blocked', target_match: 'not_checked', page_title: meta.title, reason: 'resolves but served an anti-bot/challenge page — cannot target-check' };
  }
  try {
    const raw = await matchModel(buildMatchPrompt(cite, meta));
    const verdict = parseMatch(raw);
    return { url, status: meta.status, resolution, target_match: verdict, page_title: meta.title, reason: verdict === 'mismatch' ? 'page does not correspond to the citation' : verdict };
  } catch (err) {
    return { url, status: meta.status, resolution, target_match: 'uncertain', page_title: meta.title, reason: `target-check unavailable: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Verify many citations with bounded concurrency. */
export async function verifySources(cites: SourceCitation[], concurrency = 3): Promise<SourceCheck[]> {
  const out: SourceCheck[] = [];
  for (let i = 0; i < cites.length; i += concurrency) {
    const batch = cites.slice(i, i + concurrency);
    out.push(...(await Promise.all(batch.map(verifySource))));
  }
  return out;
}

/**
 * Verify-on-generate: for a freshly-assembled source list, null the URL of any
 * citation that is dead or points to the WRONG work (a guessed link), so a report
 * never ships a false/broken link. The citation TEXT (title/author) is kept — this
 * only removes a bad URL, matching the pipeline's existing "unresolvable → url:null"
 * convention. Cross-family (the matcher is non-Claude; the synthesizer is Claude).
 * Returns the cleaned list plus how many URLs were stripped and why.
 */
export async function stripUnverifiedUrls<T extends SourceCitation>(
  sources: T[],
  concurrency = 3,
): Promise<{ sources: (T & { url: string | null })[]; stripped: number; issues: { title: string | null; url: string; issue: 'dead' | 'mismatch' }[] }> {
  const checks = await verifySources(sources, concurrency);
  const issues: { title: string | null; url: string; issue: 'dead' | 'mismatch' }[] = [];
  const cleaned = sources.map((s, i) => {
    const c = checks[i];
    const url = (s as SourceCitation).url ?? null;
    if (url && c && (c.resolution === 'dead' || c.target_match === 'mismatch')) {
      issues.push({ title: (s as SourceCitation).title ?? null, url, issue: c.resolution === 'dead' ? 'dead' : 'mismatch' });
      return { ...s, url: null };
    }
    return { ...s, url };
  });
  return { sources: cleaned, stripped: issues.length, issues };
}
