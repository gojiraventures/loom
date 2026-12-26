/**
 * Posts already live that repeat a claim a reader plan removes (Mike, 25 Dec: "when a claim is
 * removed from a report, search posts that are already live, not just drafts, and give me the
 * links"). A post matches when it shares a run of 7+ words with a removed sentence, or when it
 * shows a score or confidence number. Paraphrase is not caught; the links are for a person to read.
 */
import { normalize } from './text';

export interface LivePost { id: string; platform: string; url: string | null; text: string }
export interface LivePostHit { id: string; platform: string; url: string | null; reason: string; quote: string }

const SCORE = /\b\d{1,3}\s*\/\s*100\b|\b(?:convergence|evidence|credibility) score\b|\bconfidence(?: level| score)?\s*(?:of|at|:)?\s*\d/i;

export function removedSentences(before: string[], after: string[]): string[] {
  const kept = normalize(after.join(' | '));
  const out = new Set<string>();
  for (const t of before) for (const s of t.split(/(?<=[.!?])\s+/)) { const n = normalize(s); if (n.split(' ').length >= 7 && !kept.includes(n)) out.add(n); }
  return [...out];
}

export function postsRepeatingRemoved(removed: string[], posts: LivePost[], n = 7): LivePostHit[] {
  const grams = new Map<string, string>();
  for (const s of removed) { const w = s.split(' '); for (let i = 0; i + n <= w.length; i++) grams.set(w.slice(i, i + n).join(' '), s); }
  const hits: LivePostHit[] = [];
  for (const p of posts) {
    const w = normalize(p.text).split(' ');
    let found: LivePostHit | null = null;
    for (let i = 0; i + n <= w.length && !found; i++) { const g = w.slice(i, i + n).join(' '); const s = grams.get(g); if (s) found = { id: p.id, platform: p.platform, url: p.url, reason: 'repeats removed text', quote: s.slice(0, 160) }; }
    if (!found) { const m = p.text.match(SCORE); if (m) found = { id: p.id, platform: p.platform, url: p.url, reason: 'shows a score or confidence number', quote: m[0] }; }
    if (found) hits.push(found);
  }
  return hits;
}
