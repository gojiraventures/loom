/**
 * Citation link-health — classify whether a cited URL is genuinely dead.
 *
 * Tuned for CITATIONS, not media: scholarly hosts (JSTOR, Nature, Cambridge,
 * ResearchGate, OpenLibrary) routinely answer bots with 403 / 429 / 5xx or drop
 * the connection, even though the page is perfectly live for a human reader.
 * Treating those as "dead" produces false alarms, so ONLY a definitive 404/410
 * counts as dead. Everything ambiguous is left alone.
 *
 * Pure `classifyStatus` is unit-tested; `checkUrl` does the network call.
 */

export type LinkVerdict = 'ok' | 'blocked' | 'dead' | 'unknown';

/** Map an HTTP status (0 = network/DNS/timeout) to a verdict. Only 404/410 are
 *  treated as dead — anti-bot (401/403/405/406/429) and transient (5xx) and
 *  unreachable (0) are NOT flagged, to avoid false positives on scholarly hosts. */
export function classifyStatus(code: number): LinkVerdict {
  if (code >= 200 && code < 400) return 'ok';
  if (code === 404 || code === 410) return 'dead';
  if (code === 401 || code === 403 || code === 405 || code === 406 || code === 429) return 'blocked';
  return 'unknown'; // 0 (DNS/timeout/refused), 5xx, anything else — ambiguous, don't flag
}

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';

async function fetchStatus(url: string, timeoutMs = 20_000): Promise<number> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': BROWSER_UA },
    });
    return res.status;
  } catch {
    return 0;
  }
}

/** Check one URL. A 'dead' verdict is re-confirmed once (a single 404 can be a
 *  transient edge/CDN hiccup) before it is trusted. */
export async function checkUrl(url: string): Promise<{ code: number; verdict: LinkVerdict }> {
  const code = await fetchStatus(url);
  let verdict = classifyStatus(code);
  if (verdict === 'dead') {
    const code2 = await fetchStatus(url);
    verdict = classifyStatus(code2);
    if (verdict === 'dead') return { code: code2, verdict };
    return { code: code2, verdict };
  }
  return { code, verdict };
}

/** Extract distinct http(s) URLs from a blob of text/JSON. Trailing punctuation
 *  and common wrapper chars are stripped. */
export function extractUrls(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s"'\\)\]}>,]+/g)) {
    const u = m[0].replace(/[.,;:]+$/, ''); // trailing sentence punctuation
    if (u.length > 12) out.add(u);
  }
  return [...out];
}

/** Check many URLs with bounded concurrency; returns only the genuinely dead. */
export async function findDeadUrls(urls: string[], concurrency = 4): Promise<{ url: string; code: number }[]> {
  const dead: { url: string; code: number }[] = [];
  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const results = await Promise.all(batch.map(async (url) => ({ url, ...(await checkUrl(url)) })));
    for (const r of results) if (r.verdict === 'dead') dead.push({ url: r.url, code: r.code });
  }
  return dead;
}
