/**
 * Picks the passages of a source most relevant to a claim, by word overlap.
 * Pure code: nothing the writer produced decides which passages the checker sees.
 */
import { isAbbreviation } from './text';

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

/** Where sentences start in a source page (index 0 included). Abbreviations and initials don't end one. */
function sentenceStarts(text: string): number[] {
  const out = [0];
  for (const m of text.matchAll(/[.!?…]+["'”’)\]]*\s+(?=["“'‘(]?[A-Z0-9])|\n\s*\n/g)) {
    const at = (m.index ?? 0);
    if (text[at] === '.' && isAbbreviation(text.slice(Math.max(0, at - 20), at).match(/(\S+)$/)?.[1] ?? '')) continue;
    out.push(at + m[0].length);
  }
  return out;
}

/**
 * Widens a window to whole sentences, plus one sentence before and two after,
 * so the checker never gets a passage that starts or stops mid-sentence or is
 * cut off just before the source addresses the point (bug F10, Giza). A run of
 * text with no sentence breaks (a reference list) is capped instead.
 */
function toSentences(text: string, starts: number[], s: number, e: number, cap: number): { start: number; end: number } {
  let i = 0;
  while (i + 1 < starts.length && starts[i + 1] <= s) i++;
  let j = i;
  while (j < starts.length && starts[j] < e) j++;
  // Up to one sentence before and two after, but never more than `cap` characters
  // each way; within the cap, always stop at a sentence boundary.
  let a = Math.max(0, i - 1);
  while (a < i && starts[a] < s - cap) a++;
  let b = Math.min(starts.length, j + 2);
  while (b > j && starts[b] > e + cap) b--;
  const startSnapped = starts[a] >= s - cap && starts[a] <= s;
  let start = startSnapped ? starts[a] : s;
  const endAt = b < starts.length && starts[b] <= e + cap ? starts[b] : j < starts.length && starts[j] <= e + cap ? starts[j] : -1;
  let end = endAt >= 0 ? endAt : Math.min(text.length, e + cap);
  // No sentence boundary within reach: cut at whitespace instead.
  if (!startSnapped) while (start > 0 && !/\s/.test(text[start - 1])) start--;
  if (endAt < 0) while (end < text.length && !/\s/.test(text[end])) end++;
  return { start, end };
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
  const picked: (typeof scored)[number][] = [];
  for (const p of scored.sort((a, b) => b.score - a.score)) {
    if (p.score <= 0 || picked.length >= k) break;
    if (picked.some((q) => Math.abs(q.start - p.start) < size)) continue; // no overlapping windows
    picked.push(p);
  }
  // Whole sentences with context; merge passages that now overlap.
  const starts = sentenceStarts(source);
  const spans = picked.map((p) => ({ ...toSentences(source, starts, p.start, p.start + p.text.length, 600), score: p.score })).sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number; score: number }[] = [];
  for (const sp of spans) {
    const last = merged[merged.length - 1];
    if (last && sp.start <= last.end) { last.end = Math.max(last.end, sp.end); last.score = Math.max(last.score, sp.score); } else merged.push({ ...sp });
  }
  return merged.map((m) => ({ start: m.start, text: source.slice(m.start, m.end).trim(), score: m.score }));
}

/** True when `quote` appears in `text`, ignoring case, spacing and punctuation. */
export function quoteFound(quote: string, text: string, minLength = 12): boolean {
  const n = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const q = n(quote);
  return q.length >= minLength && n(text).includes(q);
}
