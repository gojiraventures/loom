/**
 * Picks the passages of a source most relevant to a claim, by word overlap.
 * Pure code: nothing the writer produced decides which passages the checker sees.
 */

const STOP = new Set(('a an the and or but of in on at to for from by with as is was were are be been being it its this that these those ' +
  'which who whom whose what when where why how not no than then there their they them he she his her him we our you your i ' +
  'has have had do does did can could would should may might will shall also into over under about after before between during ' +
  'such more most other some any all each both very just only one two three first later however while because so if').split(' '));

function terms(t: string): string[] {
  return (t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]+/g) ?? [])
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w));
}

export interface Passage { start: number; text: string; score: number }

/** Overlapping windows over the source, cut at whitespace. */
function windows(text: string, size: number, step: number): { start: number; text: string }[] {
  const out: { start: number; text: string }[] = [];
  for (let start = 0; start < text.length; start += step) {
    let s = start;
    while (s > 0 && s < text.length && !/\s/.test(text[s - 1])) s++;
    let e = Math.min(text.length, s + size);
    while (e < text.length && !/\s/.test(text[e])) e++;
    out.push({ start: s, text: text.slice(s, e) });
    if (e >= text.length) break;
  }
  return out;
}

/** Top passages for a claim. Numbers and names in the claim weigh double. */
export function selectPassages(source: string, claim: string, k = 3, size = 1200): Passage[] {
  const want = terms(claim);
  if (!want.length || !source) return [];
  const heavy = new Set(terms((claim.match(/\b(\d[\d,.]*|[A-Z][a-zA-Z'’-]+)\b/g) ?? []).join(' ')));
  const wins = windows(source, size, Math.floor(size / 2));
  const df = new Map<string, number>();
  const bags = wins.map((w) => new Set(terms(w.text)));
  for (const b of bags) for (const t of new Set(want)) if (b.has(t)) df.set(t, (df.get(t) ?? 0) + 1);
  const scored = wins.map((w, i) => {
    let score = 0;
    for (const t of new Set(want)) {
      if (!bags[i].has(t)) continue;
      const idf = Math.log(1 + wins.length / (df.get(t) ?? 1));
      score += idf * (heavy.has(t) ? 2 : 1);
    }
    return { ...w, score };
  });
  const picked: Passage[] = [];
  for (const p of scored.sort((a, b) => b.score - a.score)) {
    if (p.score <= 0 || picked.length >= k) break;
    if (picked.some((q) => Math.abs(q.start - p.start) < size)) continue; // no overlapping windows
    picked.push(p);
  }
  return picked.sort((a, b) => a.start - b.start);
}

/** True when `quote` appears in `text`, ignoring case, spacing and punctuation. */
export function quoteFound(quote: string, text: string): boolean {
  const n = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const q = n(quote);
  return q.length >= 12 && n(text).includes(q);
}
