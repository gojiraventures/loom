/** Small text helpers shared by the gate's checks. */

const ABBREV = new Set([
  'u.s', 'u.k', 'u.n', 'dr', 'mr', 'mrs', 'ms', 'st', 'mt', 'ft', 'vs', 'etc', 'al', 'cf', 'ca', 'c', 'e.g', 'i.e',
  'no', 'nos', 'vol', 'vols', 'pp', 'p', 'ch', 'fig', 'ed', 'eds', 'jr', 'sr', 'gen', 'col', 'lt', 'sgt', 'rev', 'prof',
  'inc', 'ltd', 'co', 'corp', 'dept', 'univ', 'approx', 'est', 'b', 'd', 'fl', 'r', 'a.d', 'b.c', 'b.c.e', 'c.e', 'n.d',
]);

/** True when the word before a period is an abbreviation or an initial, so the period does not end a sentence. */
export function isAbbreviation(wordBeforePeriod: string): boolean {
  const w = wordBeforePeriod.toLowerCase().replace(/^[("'“‘[]+/, '');
  return ABBREV.has(w) || /^[a-z]$/i.test(w) || /^([a-z]\.)+[a-z]$/i.test(w);
}

/** Splits prose into sentences, keeping trailing citation markers with their sentence. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  const re = /[.!?…]+["'”’)\]]*((?:\s*\[\d+(?:[,\s–-]+\d+)*\])*)\s+(?=["“'‘(]?[A-Z0-9])/g;
  let start = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const before = text.slice(start, m.index).match(/(\S+)$/)?.[1] ?? '';
    if (text[m.index] === '.' && isAbbreviation(before)) continue;
    out.push(text.slice(start, m.index + m[0].length).trim());
    start = m.index + m[0].length;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out.filter(Boolean);
}

/** Citation numbers used in a text: [3], [3][4], [3, 4], [3-5]. */
export function citations(text: string): number[] {
  const nums: number[] = [];
  for (const m of text.matchAll(/\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g)) {
    for (const part of m[1].split(/\s*,\s*/)) {
      const range = part.split(/\s*[–-]\s*/).map(Number);
      if (range.length === 2 && range[1] >= range[0] && range[1] - range[0] < 50) for (let n = range[0]; n <= range[1]; n++) nums.push(n);
      else nums.push(...range);
    }
  }
  return nums;
}

export const wordCount = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

/** Removes quoted passages so first-person words inside real quotations are not flagged. */
export function withoutQuotes(text: string): string {
  return text
    .replace(/“[^”]*”/g, ' ')
    .replace(/"[^"]*"/g, ' ')
    .replace(/(^|[\s(])‘[^’]*’(?=[\s.,;:!?)[]|$)/g, '$1 ')
    .replace(/(^|[\s(])'[^']*'(?=[\s.,;:!?)[]|$)/g, '$1 ');
}

export const normalize = (t: string) => t.toLowerCase().replace(/\[\d+[^\]]*\]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function clip(t: string, n = 160): string {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
