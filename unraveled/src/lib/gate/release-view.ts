/**
 * What the approval screen shows (Mike, 26 Dec): every change between what readers see now and what
 * they would see after approval, field by field, card by card, with nothing summarised away; and the
 * warning before an undo brings back an older version that held a claim removed as false.
 */
import { readerFields } from './fields';
import { applyEdits, applyHides } from './hides';
import { quoteFound } from './passages';
import { parsePlan } from './reader-plan';
import type { Card, Version } from './release';

export interface Change { kind: 'text' | 'card' | 'audio'; path: string; where: string; before: string | null; after: string | null }

/** The page as readers see it under a version: the stored report with its plan applied. */
export function shownFields(v: Version): Map<string, { where: string; text: string }> {
  const plan = parsePlan(v.plan);
  const shown = applyHides(applyEdits(v.report, plan.edits), plan.hides);
  return new Map(readerFields(shown).map((f) => [f.path, { where: f.where, text: f.text }]));
}

const cardText = (c: Card) => c.context?.trim() || c.bio?.trim() || '';

export function versionChanges(live: Version | null, cand: Version): Change[] {
  const out: Change[] = [];
  const before = live ? shownFields(live) : new Map<string, { where: string; text: string }>();
  const after = shownFields(cand);
  // Field order follows the page: the candidate's order first, then anything only the live page has.
  for (const path of [...new Set([...after.keys(), ...before.keys()])]) {
    const b = before.get(path), a = after.get(path);
    if (b?.text === a?.text) continue;
    out.push({ kind: 'text', path, where: (a ?? b)!.where, before: b?.text ?? null, after: a?.text ?? null });
  }
  const liveHidden = live ? parsePlan(live.plan).hideEntities : [];
  const candHidden = parsePlan(cand.plan).hideEntities;
  const key = (c: Card) => `${c.kind}:${c.slug}`;
  const liveCards = new Map((live?.cards ?? []).map((c) => [key(c), c]));
  const candCards = new Map(cand.cards.map((c) => [key(c), c]));
  for (const k of [...new Set([...candCards.keys(), ...liveCards.keys()])]) {
    const b = liveCards.get(k), a = candCards.get(k);
    const bText = b && !liveHidden.includes(b.slug) ? cardText(b) : null;
    const aText = a && !candHidden.includes(a.slug) ? cardText(a) : null;
    if (bText === aText) continue;
    out.push({ kind: 'card', path: `card:${k}`, where: `Card: ${(a ?? b)!.name}`, before: bText, after: aText });
  }
  const audio = (v: Version | null) => (v && !parsePlan(v.plan).hideAudio ? v.report.audio_script?.trim() || null : null);
  if (audio(live) !== audio(cand)) out.push({ kind: 'audio', path: 'audio_script', where: 'Audio overview', before: audio(live), after: audio(cand) });
  return out;
}

/**
 * Before an undo: claims on the removed list that the older version would bring back. A claim counts
 * when its words are on the older page, or when it was removed after the release being undone (the
 * older page then most likely still holds it; wording may differ, so this errs toward warning).
 */
export function undoWarnings(removed: { claim: string; removed_at: string }[], undoneReleaseAt: string, olderPageText: string): string[] {
  return removed.filter((r) => quoteFound(r.claim, olderPageText) || new Date(r.removed_at) > new Date(undoneReleaseAt)).map((r) => r.claim);
}

/** Word-level difference, so a one-word fix is visible inside a long paragraph. */
export function wordDiff(a: string, b: string): { op: 'same' | 'del' | 'ins'; text: string }[] {
  const x = a.split(/(\s+)/), y = b.split(/(\s+)/);
  if (x.length * y.length > 4_000_000) return [{ op: 'del', text: a }, { op: 'ins', text: b }];
  const L = Array.from({ length: x.length + 1 }, () => new Uint32Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out: { op: 'same' | 'del' | 'ins'; text: string }[] = [];
  const push = (op: 'same' | 'del' | 'ins', text: string) => { const l = out[out.length - 1]; if (l?.op === op) l.text += text; else out.push({ op, text }); };
  let i = 0, j = 0;
  while (i < x.length && j < y.length) {
    if (x[i] === y[j]) { push('same', x[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) push('del', x[i++]); else push('ins', y[j++]);
  }
  while (i < x.length) push('del', x[i++]);
  while (j < y.length) push('ins', y[j++]);
  return out;
}
