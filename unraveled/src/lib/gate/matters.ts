/**
 * R130 3 (Mike chose R130 in the chat, 31 Dec): "would this mislead a reader about something that matters?"
 * A fault the checker found in its own judgement (too strong, uncited, a wrong number, an unclear intro…) is asked
 * this one question, all of a run's faults in one call. If the answer is a plain "no", the fault is noted on the
 * release screen and does not block. Anything else blocks, as now: a "yes", a "maybe", no answer, or no reply.
 * Fabricated or unsupported claims, wrong sources, the page contradicting itself or its source, removed claims coming
 * back, and checks that could not run are never asked: they block exactly as before. Code checks are not asked yet.
 * It is a separate question, so the checker's own questions, and every saved answer, stay as they are.
 */
import type { AskModel } from './checker';
import type { CheckId, GateIssue } from './types';
import type { RunResult } from './release';

/** Never asked; always block (R130 3: "fabricated", "wrong source" and "contradicts itself" keep blocking exactly as now). */
export const ALWAYS_BLOCKS = new Set<CheckId>(['unsupported_claim', 'not_found', 'wrong_source', 'citation_mismatch', 'citation_not_found', 'contradicted_by_source', 'change_conflict', 'dangling_reference', 'versions_disagree', 'removed_claim', 'check_could_not_run']);
/** The checker's judgement faults: asked whether they matter. */
export const ASKED = new Set<CheckId>(['uncited_fact', 'overstated', 'numbers_wrong', 'heading_mismatch', 'unclear_intro', 'off_topic', 'not_in_report']);

export type Noted = GateIssue & { why: string };
export interface Sorted { blocking: GateIssue[]; noted: Noted[] }

export const MATTERS_SYSTEM = `You check faults that another checker found in a published research report. For each fault, answer one question: would this fault mislead a reader about something that matters?
- It always matters if the text is false, says the opposite of the source, is clearly stronger than the source, gets a name, date or number wrong in a way that changes the meaning, is unfair to a person or a faith, or could hurt someone's health.
- It does not matter if it is rounding, wording, style, a missing detail that changes nothing, or "could be more precise".
- An uncited sentence (one with no source) is small only if it joins sentences or repeats what a cited sentence beside it says. If it brings in a new name, number, date, event or cause, it matters: an uncited fact may be invented. The sentences before and after it are given when known.
- When in doubt about something small, it does not matter. When in doubt about something that matters, it matters.
Return {"items":[{"id":"1","matters":true|false,"why":"a few words"}]}`;

/** The sentences just before and after a fault's text, when they can be found (R131 1). */
export type Context = (i: GateIssue) => { before?: string; after?: string } | null;

export async function sortByWhatMatters(ask: AskModel, issues: GateIssue[], context?: Context): Promise<Sorted> {
  const asked = issues.filter((i) => ASKED.has(i.check));
  if (!asked.length) return { blocking: issues, noted: [] };
  const around = (i: GateIssue) => { const c = context?.(i); return `${c?.before ? `\nBEFORE: ${c.before}` : ''}${c?.after ? `\nAFTER: ${c.after}` : ''}`; };
  const user = asked.map((i, n) => `=== ${n + 1} (${i.check}) at ${i.where}\nFAULT: ${i.reason}${i.excerpt ? `\nTEXT: "${i.excerpt}"` : ''}${around(i)}`).join('\n\n');
  let items: { id?: unknown; matters?: unknown; why?: unknown }[] = [];
  try { items = (JSON.parse((await ask(MATTERS_SYSTEM, user)).match(/\{[\s\S]*\}/)?.[0] ?? '{}') as { items?: typeof items }).items ?? []; } catch { items = []; }
  const small = new Map<GateIssue, string>();
  for (const it of Array.isArray(items) ? items : []) {
    const i = asked[Number(it?.id) - 1];
    // Only a plain "no" is noted; anything else blocks.
    if (i && it.matters === false) small.set(i, String(it.why ?? '').trim() || 'does not mislead a reader');
  }
  return { blocking: issues.filter((i) => !small.has(i)), noted: [...small].map(([i, why]) => ({ ...i, why })) };
}

/** The run's result with the noted faults taken out of the new failures, and the verdict worked out again by the same rule. */
export function withMatters(r: RunResult, s: Sorted, isNewReport: boolean): RunResult & { noted: Noted[] } {
  const newFailures = s.blocking;
  const verdict: RunResult['verdict'] = newFailures.some((i) => i.check === 'check_could_not_run') ? 'could_not_run'
    : newFailures.length ? 'fail' : !isNewReport && r.stillOpen.length ? 'improves' : 'pass';
  return { ...r, newFailures, verdict, noted: s.noted };
}
