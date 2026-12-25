/**
 * Permanent check (Mike, 24 Dec): when a claim is removed, search every place a
 * reader or listener could still meet it: report fields, subtitle, map and
 * timeline entries, audio script, share description and unposted social copy.
 * A hit means the claim is still out there and the change is not done.
 */
import { sentences } from './text';

export interface Place { where: string; text: string }
export interface Removal { removed: string; patterns?: RegExp[] }
export interface Hit { where: string; match: string }

const norm = (t: string) => t.toLowerCase().replace(/\[\d+[^\]]*\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * What an edit actually removes: the sentences of the old text that the new
 * text no longer contains, questions aside. A change of citation number or a reworded clause
 * keeps the rest of the sentence, so only genuinely dropped wording is swept.
 */
export function removedBy(from: string, to: string): string[] {
  const kept = norm(to);
  const parts = from.split('\n').flatMap((l) => sentences(l)).map((x) => x.trim()).filter(Boolean);
  const whole = parts.length ? parts : [from];
  // A question asserts nothing, so dropping one from an intro leaves no claim to chase.
  return whole.filter((x) => { const k = norm(x); return k && !x.endsWith('?') && !kept.includes(k); });
}

export function sweepRemoved(places: Place[], removals: Removal[]): Hit[] {
  const hits: Hit[] = [];
  for (const p of places) {
    const flat = norm(p.text);
    for (const r of removals) {
      const key = norm(r.removed);
      // A whole removed sentence (at least five words) found again.
      if (key.split(' ').length >= 5 && flat.includes(key)) {
        const sentence = p.text.split('\n').flatMap((l) => sentences(l)).find((s) => norm(s).includes(key)) ?? r.removed;
        hits.push({ where: p.where, match: sentence.trim() });
      }
      for (const re of r.patterns ?? []) {
        const m = p.text.match(re);
        if (m) hits.push({ where: p.where, match: m[0] });
      }
    }
  }
  return hits.filter((h, i) => hits.findIndex((x) => x.where === h.where && x.match === h.match) === i);
}

/**
 * Permanent check (25 Dec): a removed sentence takes with it the next sentence when
 * that sentence points back at it ("That combination…", "This means…"). Returns
 * such sentences that are still in `after`.
 */
export function danglingReferences(before: string, removed: string, after: string): string[] {
  const out: string[] = [];
  for (const gone of removed.split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean)) {
    const at = before.indexOf(gone);
    if (at < 0) continue;
    const next = before.slice(at + gone.length).trim().split(/(?<=[.!?])\s+(?=[A-Z"'])/)[0]?.trim();
    if (next && /^(That|This|These|Those|Such|It|Its|He|She|They|Their)\b/.test(next) && after.includes(next) && !removed.includes(next)) out.push(next);
  }
  return out;
}
