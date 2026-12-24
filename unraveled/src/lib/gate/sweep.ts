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
