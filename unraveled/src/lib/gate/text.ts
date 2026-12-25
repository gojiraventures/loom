/** Small text helpers shared by the gate's checks. */

const ABBREV = new Set([
  'u.s', 'u.k', 'u.n', 'dr', 'mr', 'mrs', 'ms', 'st', 'mt', 'ft', 'vs', 'etc', 'al', 'cf', 'ca', 'c', 'e.g', 'i.e',
  'no', 'nos', 'vol', 'vols', 'pp', 'p', 'ch', 'fig', 'ed', 'eds', 'jr', 'sr', 'gen', 'col', 'lt', 'sgt', 'rev', 'prof',
  'inc', 'ltd', 'co', 'corp', 'dept', 'univ', 'approx', 'est', 'b', 'd', 'fl', 'r', 'a.d', 'b.c', 'b.c.e', 'c.e', 'n.d',
  // Titles (bug F09: "Br. Guy Consolmagno" cut a claim in half)
  'br', 'fr', 'bro', 'bros', 'msgr', 'mgr', 'bp', 'abp', 'card', 'ven', 'bl', 'revd', 'sen', 'rep', 'reps', 'gov', 'pres',
  'hon', 'amb', 'capt', 'cpt', 'maj', 'cmdr', 'cdr', 'adm', 'brig', 'cpl', 'pvt', 'esq', 'mme', 'mlle', 'messrs', 'sts', 'rt',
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
    .replace(/(^|[\s(])'(?:[^']|(?<=\w)'(?=\w))*'(?=[\s.,;:!?)[]|$)/g, '$1 ');
}

export const normalize = (t: string) => t.toLowerCase().replace(/\[\d+[^\]]*\]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

export function clip(t: string, n = 160): string {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

/**
 * An editor's instruction rather than reader text: "Correct the title in reference [13] to…",
 * "Delete the sentence and its citation marker.", "In [22], replace X with Y". The Dec 22
 * bulk auto-fix pasted fixes like these into the prose instead of carrying them out.
 * Capitalised imperative verbs only, so ordinary prose ("cut out and replace the entry") passes.
 */
export const REPAIR_INSTRUCTION = new RegExp([
  String.raw`\b(?:Delete|Remove|Correct|Change|Replace|Relabel|Retain|Insert|Rewrite|Revise|Amend|Update|Restore|Reword|Rephrase)\b(?: the| this| that| its)?(?: existing)? (?:sentence|clause|citation|title|year|date|URL|link|DOI|reference|attribution|entry|author|iconography clause|opening sentence|unrelated URL)\b`,
  String.raw`\b(?:Correct|Change|Replace|Relabel|Update|Fix|Amend) reference \[\d+\]`,
  String.raw`\bIn (?:reference )?\[\d+\], (?:replace|remove|change|correct|delete|identify)\b`,
  String.raw`\b(?:title|year|date|author|URL|DOI) in (?:reference )?\[\d+\] to\b`,
  String.raw`\bend the sentence (?:after|at|with)\b`,
  String.raw`(?:^|[.!?]\s+)Keep the (?:sentence|text|clause|description)\b`,
  String.raw`\bretain the bibliographic reference\b`,
  String.raw`\bits citation marker\b`,
].join('|'));
