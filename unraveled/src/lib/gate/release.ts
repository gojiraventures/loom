/**
 * What a gate run says about one exact version (Mike, 26 Dec):
 *   - a new report needs a full pass: no blockers at all;
 *   - a live report may improve in steps: the change is allowed if it adds no new failure of any
 *     kind, even if older problems remain ("improves"); anything new blocks, including a new
 *     uncited claim, while uncited claims already live are recorded and do not block;
 *   - a check that could not run is never a pass;
 *   - claims whose source could not be read are soft fails: they block until Mike decides, one by one.
 */
import { checkRemovedClaims, type AskModel } from './checker';
import { codeChecks } from './code-checks';
import { readerFields } from './fields';
import { applyEdits, applyHides } from './hides';
import { parsePlan } from './reader-plan';
import type { GateIssue, ReportRow } from './types';

export type Verdict = 'pass' | 'improves' | 'fail' | 'could_not_run';
export interface SoftFail { key: string; claim: string; source: string; url: string | null; passage: string | null }
export interface RunResult { verdict: Verdict; fixed: GateIssue[]; newFailures: GateIssue[]; stillOpen: GateIssue[]; softFails: SoftFail[] }

/** Same problem in the same place, independent of wording of the reason. */
export function issueKey(i: GateIssue): string {
  const ex = (i.excerpt ?? '').toLowerCase().replace(/\[\d+[^\]]*\]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${i.check}|${i.path}|${ex}`;
}

export function judge(opts: { isNewReport: boolean; candidate: GateIssue[]; baseline: GateIssue[]; softFails?: SoftFail[] }): RunResult {
  const softFails = opts.softFails ?? [];
  const cand = new Map(opts.candidate.map((i) => [issueKey(i), i]));
  const base = new Map(opts.baseline.map((i) => [issueKey(i), i]));
  const fixed = [...base].filter(([k]) => !cand.has(k)).map(([, i]) => i);
  if (opts.candidate.some((i) => i.check === 'check_could_not_run')) {
    return { verdict: 'could_not_run', fixed, newFailures: opts.candidate.filter((i) => i.check === 'check_could_not_run'), stillOpen: [], softFails };
  }
  if (opts.isNewReport) {
    return { verdict: opts.candidate.length ? 'fail' : 'pass', fixed: [], newFailures: opts.candidate, stillOpen: [], softFails };
  }
  const newFailures = [...cand].filter(([k]) => !base.has(k)).map(([, i]) => i);
  const stillOpen = [...cand].filter(([k]) => base.has(k)).map(([, i]) => i);
  const verdict: Verdict = newFailures.length ? 'fail' : stillOpen.length ? 'improves' : 'pass';
  return { verdict, fixed, newFailures, stillOpen, softFails };
}

/** One exact version as the database froze it: the report, its reader plan, its cards, its audio script. */
export interface Card { kind: 'person' | 'institution'; slug: string; name: string; bio: string | null; role?: string | null; context?: string | null }
export interface Version { report: ReportRow & { audio_script?: string | null }; plan: unknown; cards: Card[] }

/**
 * Every problem in what readers would see of this version: the code checks on the page after the
 * plan, and the removed-claims check (independent checker) on every field, every card shown and the
 * audio script. A check that cannot run is reported as such, never as a pass.
 */
export async function gateIssues(v: Version, opts: { ask: AskModel; removed: string[] }): Promise<GateIssue[]> {
  const plan = parsePlan(v.plan);
  const shown = applyHides(applyEdits(v.report, plan.edits), plan.hides);
  const issues = [...codeChecks(shown, v.report).blockers];
  const items = readerFields(shown).map((f) => ({ id: f.path, label: f.where, text: f.text }));
  for (const c of v.cards) {
    const shown = c.context?.trim() || c.bio?.trim();   // the page shows the link's context in place of the bio
    if (plan.hideEntities.includes(c.slug) || !shown) continue;
    items.push({ id: `card:${c.kind}:${c.slug}`, label: `Card: ${c.name}`, text: shown });
  }
  if (!plan.hideAudio && v.report.audio_script?.trim()) items.push({ id: 'audio_script', label: 'Audio script', text: v.report.audio_script });
  try {
    for (const h of await checkRemovedClaims(opts.ask, opts.removed, items)) {
      const item = items.find((i) => i.id === h.id);
      issues.push({ check: 'removed_claim', path: h.id, where: item?.label ?? h.id, excerpt: h.quote,
        reason: `Repeats a claim removed as false: "${h.removed}"${h.verified ? '' : ' (the checker\'s quote was not found word for word; failing to be safe)'}` });
    }
  } catch (e) {
    issues.push({ check: 'check_could_not_run', path: 'removed_claims', where: 'Whole report', reason: `The removed-claims check could not run: ${(e as Error).message}` });
  }
  return issues;
}
