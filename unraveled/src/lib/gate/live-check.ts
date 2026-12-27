/**
 * After a hide or take-down, is the text really gone from the live page? (Mike, 27 Dec: a hide must
 * remove the text; check the live page after every hide and show a clear error if it is still there.)
 */

/** Visible words of a page: no scripts, styles or tags; entities decoded; lower case; one space. */
export function visibleText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '')
    .toLowerCase().replace(/\s+/g, ' ');
}

/** Does the page still show the hidden text? Looks for its opening, middle and closing words. */
export function stillShows(html: string, hidden: string): boolean {
  const page = visibleText(html);
  const t = visibleText(hidden).trim();
  if (t.length < 12) return page.includes(t) && t.length > 0;
  const w = Math.min(60, t.length);
  const probes = [t.slice(0, w), t.slice(Math.max(0, Math.floor(t.length / 2) - w / 2), Math.floor(t.length / 2) + w / 2), t.slice(-w)];
  return probes.some((p) => p.trim().length >= 12 && page.includes(p.trim()));
}

type Fetch = (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; text: () => Promise<string> }>;

/** Refreshes the report's page, then reads its short and full views. Null when the text is gone everywhere. */
export async function verifyHidden(slug: string, hidden: string, f: Fetch = fetch): Promise<string | null> {
  await f('/api/admin/releases/revalidate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }) }).catch(() => null);
  const where: string[] = [];
  for (const view of ['overview', 'deep'] as const) {
    const r = await f(`/topics/${slug}?view=${view}&checked=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
    if (!r) return `Could not load the ${view === 'overview' ? 'short' : 'full'} page to check the hide. Check it yourself before relying on it.`;
    if (r.status === 404) continue;
    if (stillShows(await r.text(), hidden)) where.push(view === 'overview' ? 'the short page' : 'the full page');
  }
  return where.length ? `The hide was recorded, but the text is STILL SHOWING on ${where.join(' and ')}. Do not rely on it; tell Claude.` : null;
}

/** After "Hide this report": the page must be gone. */
export async function verifyTakenDown(slug: string, f: Fetch = fetch): Promise<string | null> {
  await f('/api/admin/releases/revalidate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }) }).catch(() => null);
  const r = await f(`/topics/${slug}?checked=${Date.now()}`, { cache: 'no-store' }).catch(() => null);
  if (!r) return 'Could not load the report page to check the take-down. Check it yourself.';
  return r.status === 404 ? null : `The take-down was recorded, but the report page still loads (HTTP ${r.status}). Do not rely on it; tell Claude.`;
}
