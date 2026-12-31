/**
 * What a gate run says about one exact version (Mike, 26 Dec):
 *   - a new report needs a full pass: no blockers at all;
 *   - a live report may improve in steps: the change is allowed if it adds no new failure of any
 *     kind, even if older problems remain ("improves"); anything new blocks, including a new
 *     uncited claim, while uncited claims already live are recorded and do not block;
 *   - a check that could not run is never a pass;
 *   - claims whose source could not be read are soft fails: they block until Mike decides, one by one.
 */
import { checkChangeConflicts, checkExtrasAgainstReport, checkRemovedClaims, type AskModel, type ChangeConflict, type ChangedPiece, type ExtraItem } from './checker';
import { codeChecks } from './code-checks';
import { runGate, SOURCE_CHECKED_ROLES, type GateDeps } from './gate';
import { readerFields } from './fields';
import { applyEdits, applyHides } from './hides';
import { quoteFound } from './passages';
import { citations, clip, sentences } from './text';
import { parsePlan } from './reader-plan';
import { shownFields, versionChanges } from './release-view';
import { ARCHIVE_NOT_READABLE, NO_ARCHIVE } from './fetch-notes';
import type { CheckId, GateIssue, GateResult, ProofReuse, ReportRow } from './types';
import { inDate, provedByBoth, type ProofMemory } from './proof-memory';
import { sortByWhatMatters, withMatters, type Noted } from './matters';
import { applyReadings, type Reading } from './more-reading';

export type Verdict = 'pass' | 'improves' | 'fail' | 'could_not_run';
export interface SoftFail { key: string; claim: string; source: string; url: string | null; passage: string | null;
  /** Shown to Mike with the sign-off, e.g. that the sentence is close to a claim removed earlier (R99 4). */
  note?: string }
export interface RunResult { verdict: Verdict; fixed: GateIssue[]; newFailures: GateIssue[]; stillOpen: GateIssue[]; softFails: SoftFail[]; reused?: ProofReuse;
  /** R130 3: new faults the checker found that would not mislead a reader about anything that matters; they don't block. */
  noted?: Noted[] }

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

/** A claim whose cited source could not be read: Mike decides it, one by one (Mike, 26 Dec). */
const UNREAD = /^source \[(\d+)\](?: could not be read: |: only the abstract is readable)/;
/** A source the checker could not place even when shown its title page (R94 3a): one sign-off for the source. */
const IDENTITY_UNSURE = /^source \[(\d+)\] could not be confirmed as the cited work: ([\s\S]*)$/;
export const IDENTITY_KEY = 'source_identity|';

/**
 * Separates claims whose every cited source was unreadable (Mike signs those off, one by one) from
 * everything else. A claim with one readable source that failed, or a model call that failed, stays
 * a blocker: only "could not read the source" is Mike's to decide.
 */
export function splitUnread(blockers: GateIssue[], sources: { title?: string | null; author?: string | null; year?: number | string | null; url?: string | null }[]): { issues: GateIssue[]; unread: SoftFail[] } {
  const issues: GateIssue[] = [], unread: SoftFail[] = [];
  for (const b of blockers) {
    const id = b.check === 'check_could_not_run' ? IDENTITY_UNSURE.exec(b.reason) : null;
    if (id) {
      const n = Number(id[1]), x = sources[n - 1];
      unread.push({ key: `${IDENTITY_KEY}${n}|${x?.url ?? ''}`, claim: `Is the link for source [${n}] the cited work? The checker could not tell: ${id[2]}`,
        source: [x?.title, x?.author, x?.year].filter(Boolean).join(', ') || `Source [${n}]`, url: x?.url ?? null, passage: null });
      continue;
    }
    // The fetcher's two notes belong to their source; strip exactly those, then split as before. Anything else after "; " is
    // a separate reason and keeps the claim a blocker.
    const parts = b.check === 'check_could_not_run' ? b.reason.split(ARCHIVE_NOT_READABLE).join('').split(NO_ARCHIVE).join('').split('; ') : [];
    if (!parts.length || !parts.every((r) => UNREAD.test(r))) { issues.push(b); continue; }
    const nums = parts.map((r) => Number(UNREAD.exec(r)![1]));
    const srcs = nums.map((n) => sources[n - 1]);
    unread.push({ key: issueKey(b), claim: b.excerpt ?? '',
      source: srcs.map((x, i) => [x?.title, x?.author, x?.year].filter(Boolean).join(', ') || `Source [${nums[i]}]`).join('; '),
      url: srcs.find((x) => x?.url)?.url ?? null, passage: null });
  }
  return { issues, unread };
}

/**
 * A removed claim and its tier (Mike, 27 Dec). "false": a reliable source contradicts it; it may never
 * be stated as fact again (described as a myth or debunked is fine). "unsupported": no source backed it;
 * it may come back only in a cited sentence the gate confirms its source supports. A bare string is "false".
 */
export interface RemovedClaim { claim: string; tier: 'false' | 'unsupported' }
export interface GateDepsLite { ask: AskModel; removed: (string | RemovedClaim)[]; fetchSource?: GateDeps['fetchSource']; concurrency?: number; isolate?: (path: string) => boolean; proofMemory?: ProofMemory }

/**
 * Every problem in what readers would see of this version: the full gate on the page after the plan
 * (code checks and the independent checker: sources, headings and pull quotes, short versions,
 * intro, numbers, relevance, uncited facts), plus the removed-claims check on every field, every
 * card shown and the audio script. A check that cannot run is reported as such, never as a pass.
 * Claims whose cited source could not be read come back separately: they need Mike's sign-off.
 * Without fetchSource only the code checks and the removed-claims check run (tests).
 */
export async function gateVersion(v: Version, opts: GateDepsLite): Promise<{ issues: GateIssue[]; unread: SoftFail[]; proofs?: GateResult['proofs']; reused?: ProofReuse }> {
  const plan = parsePlan(v.plan);
  const shown = applyHides(applyEdits(v.report, plan.edits), plan.hides);
  const issues: GateIssue[] = [];
  const unread: SoftFail[] = [];
  let supported: { path: string; sentence: string }[] = [];
  let proofs: GateResult['proofs'], reused: ProofReuse | undefined;
  if (opts.fetchSource) {
    const res = await runGate(shown, { ask: opts.ask, fetchSource: opts.fetchSource, concurrency: opts.concurrency ?? 6, isolate: opts.isolate, proofQuotes: plan.proofQuotes, proofQuoteErrors: plan.proofQuoteErrors, proofMemory: opts.proofMemory });
    supported = res.supported ?? [];
    proofs = res.proofs; reused = res.reused;
    const split = splitUnread(res.blockers, shown.synthesized_output.sources ?? []);
    issues.push(...split.issues); unread.push(...split.unread);
  } else {
    issues.push(...codeChecks(shown, v.report).blockers);
  }
  const items = readerFields(shown).map((f) => ({ id: f.path, label: f.where, text: f.text }));
  for (const c of v.cards) {
    const text = c.context?.trim() || c.bio?.trim();   // the page shows the link's context in place of the bio
    if (plan.hideEntities.includes(c.slug) || !text) continue;
    items.push({ id: `card:${c.kind}:${c.slug}`, label: `Card: ${c.name}`, text });
  }
  if (!plan.hideAudio && v.report.audio_script?.trim()) items.push({ id: 'audio_script', label: 'Audio script', text: v.report.audio_script });
  // Cards and the audio script against the report (Mike, 27 Dec): they may not state as fact what the
  // report does not support. Only with the full gate (the checker); the audio is read in parts.
  if (opts.fetchSource) {
    const extras: ExtraItem[] = items.filter((i) => i.id.startsWith('card:'));
    if (!plan.hideAudio && v.report.audio_script?.trim()) {
      let part = '', n = 0;
      for (const s of sentences(v.report.audio_script)) {
        if (part && part.length + s.length > 1500) { extras.push({ id: `audio_script#${++n}`, label: `Audio script, part ${n}`, text: part.trim() }); part = ''; }
        part += `${s} `;
      }
      if (part.trim()) extras.push({ id: `audio_script#${++n}`, label: `Audio script, part ${n}`, text: part.trim() });
    }
    if (extras.length) {
      const full = readerFields(shown).filter((f) => f.role === 'body' && !f.path.startsWith('@')).map((f) => `[${f.where}]\n${f.text}`).join('\n\n');
      try {
        for (let i = 0; i < extras.length; i += 8) {
          for (const r of await checkExtrasAgainstReport(opts.ask, extras.slice(i, i + 8), full)) {
            if (r.verdict === 'supported') continue;
            const item = extras.find((x) => x.id === r.id)!;
            const path = r.id.startsWith('audio_script') ? 'audio_script' : r.id;
            const excerpt = r.quote && quoteFound(r.quote, item.text) ? r.quote : item.text.slice(0, 200);
            if (r.verdict === 'unsure') issues.push({ check: 'check_could_not_run', path, where: item.label, reason: `The checker could not tell whether this matches the report: ${r.reason}`, excerpt });
            else issues.push({ check: r.verdict === 'contradicts' ? 'versions_disagree' : 'not_in_report', path, where: item.label, reason: r.reason, excerpt });
          }
        }
      } catch (e) {
        issues.push({ check: 'check_could_not_run', path: 'cards', where: 'Cards and audio', reason: `not checked: the card and audio check could not run: ${(e as Error).message}` });
      }
    }
  }
  try {
    const removed = opts.removed.map((r): RemovedClaim => (typeof r === 'string' ? { claim: r, tier: 'false' } : r));
    // The same words on both lists count as false: the stricter tier wins.
    const tierOf = new Map<string, RemovedClaim['tier']>();
    for (const r of removed) if (tierOf.get(r.claim) !== 'false') tierOf.set(r.claim, r.tier);
    const readerPaths = new Set(readerFields(shown).map((f) => f.path));   // not cards or the audio
    const shortView = new Set(readerFields(shown).filter((f) => !SOURCE_CHECKED_ROLES.includes(f.role)).map((f) => f.path));
    for (const h of await checkRemovedClaims(opts.ask, [...tierOf.keys()], items)) {
      const item = items.find((i) => i.id === h.id);
      const tier = tierOf.get(h.removed) ?? 'false';
      if (tier === 'unsupported' && item && h.verified && readerPaths.has(h.id)) {
        const v = restatement(h.id, h.quote, item.text, supported, unread, shortView.has(h.id));
        if (v.pass) continue;
        // R99 4: every sentence the quote covers is cited, and each is confirmed or on the unreadable-source
        // sign-off list. Those stay sign-offs, and Mike sees that they are close to a removed claim.
        if (v.signoffs) {
          const note = `This is close to a claim removed earlier: "${h.removed}"`;
          for (const u of v.signoffs) {
            if (u.key.split('|')[1] === h.id) u.note ??= note;   // the sentence's own sign-off, in this field
            else unread.push({ ...u, key: `removed_claim|${h.id}|${u.key}`, source: `${u.source} (repeated in ${item.label})`, note });
          }
          continue;
        }
      }
      issues.push({ check: 'removed_claim', path: h.id, where: item?.label ?? h.id, excerpt: h.quote,
        reason: (tier === 'false'
          ? `Repeats a claim removed as false: "${h.removed}"`
          : `Repeats a claim removed as unsupported: "${h.removed}". It may come back only in a cited sentence whose source the gate confirms supports it`)
          + (h.verified ? '' : ' (the checker\'s quote was not found word for word; failing to be safe)') });
    }
  } catch (e) {
    issues.push({ check: 'check_could_not_run', path: 'removed_claims', where: 'Whole report', reason: `The removed-claims check could not run: ${(e as Error).message}` });
  }
  return { issues, unread, ...(proofs ? { proofs } : {}), ...(reused ? { reused } : {}) };
}

/**
 * An unsupported-tier claim may come back only where the full gate confirmed it: every sentence the
 * restating words cover is cited, and every cited part of each was found supported by its source. Cards
 * and the audio script are not source-checked, so it never passes there.
 */
export function supportedRestatement(path: string, quote: string, text: string, supported: { path: string; sentence: string }[], shortView = false): boolean {
  return restatement(path, quote, text, supported, [], shortView).pass;
}
/** The sentences of `text` that the checker's quote covers: the shortest run of consecutive sentences holding it (R99 4). */
const bare = (t: string) => t.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '');
export function quotedSentences(quote: string, text: string): string[] | null {
  const all = sentences(text);
  for (let len = 1; len <= all.length; len++) for (let i = 0; i + len <= all.length; i++) {
    const run = all.slice(i, i + len);
    // Citation markers are compared without: the checker may copy them into its quote or leave them out.
    if (quoteFound(bare(quote), bare(run.join(' ')))) return run;
  }
  return null;
}
/**
 * A restatement judged sentence by sentence (R99 4). Each sentence the quote covers must be cited, and either
 * confirmed (in its own field; for the short view, the same sentence anywhere in the full report) or on the
 * unreadable-source sign-off list. All confirmed: pass. Some on the list: those stay sign-offs. Otherwise: block.
 */
function restatement(path: string, quote: string, text: string, supported: { path: string; sentence: string }[], unread: SoftFail[], shortView: boolean): { pass: boolean; signoffs?: SoftFail[] } {
  const run = quotedSentences(quote, text);
  if (!run) return { pass: false };
  const signoffs: SoftFail[] = [];
  for (const s of run) {
    if (!citations(s).length) return { pass: false };
    // R94 3b: the short view's sentences are not checked against sources, so there the same sentence confirmed
    // in the full report counts. Everywhere else it must be confirmed in its own field.
    if (supported.some((x) => (x.path === path || shortView) && sameSentence(x.sentence, s))) continue;
    const u = unreadFor(s, unread);
    if (!u) return { pass: false };
    signoffs.push(u);
  }
  return signoffs.length ? { pass: false, signoffs } : { pass: true };
}
const sameSentence = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
/** An unreadable-source sign-off for this sentence (its claim is the sentence, without markers, clipped). */
function unreadFor(sentence: string, unread: SoftFail[]): SoftFail | undefined {
  const bare = clip(sentence.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').trim());
  return unread.find((u) => !u.key.startsWith(IDENTITY_KEY) && u.claim === bare);
}

/** Kept for the code-only callers: the issues alone. */
export async function gateIssues(v: Version, opts: GateDepsLite): Promise<GateIssue[]> {
  return (await gateVersion(v, opts)).issues;
}

/** Worst first: false or contradictory, then unsourced, then everything else (Mike, 26 Dec). */
export const FALSE_OR_CONTRADICTORY: ReadonlySet<CheckId> = new Set<CheckId>(['removed_claim', 'change_conflict', 'dangling_reference', 'unsupported_claim', 'not_found', 'proof_quote_not_found', 'proof_quote_unmatched',
  'wrong_source', 'versions_disagree', 'numbers_wrong', 'overstated', 'heading_mismatch', 'source_mismatch', 'count_mismatch']);
const ORDER: CheckId[] = [...FALSE_OR_CONTRADICTORY, 'unsourced_certainty', 'uncited_fact', 'missing_citation', 'check_could_not_run', 'copied_entry', 'off_topic', 'garbled_text', 'cut_off', 'first_person', 'leaked_notes', 'score_shown'];
const rank = (c: CheckId) => { const i = ORDER.indexOf(c); return i < 0 ? ORDER.length : i; };
export const worstFirst = (xs: GateIssue[]) => [...xs].sort((a, b) => rank(a.check) - rank(b.check));

/**
 * A changed section reduced to the sentences the change actually wrote or removed, so that old,
 * untouched sentences in the same section stay old (found on the Dragon run, 26 Dec). A whole new
 * or removed section stays whole.
 */
type SourceRef = { title?: string | null; url?: string | null };
/**
 * A sentence with each citation number replaced by the work it points to, so a sentence whose numbers
 * only moved (a source removed or added earlier in the list) reads the same (Mike, 27 Dec).
 */
function byWork(sentence: string, sources?: SourceRef[]): string {
  if (!sources) return sentence;
  return sentence.replace(/\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g, (_m, inner: string) =>
    `[${citations(`[${inner}]`).map((n) => { const s = sources[n - 1]; return s ? (s.url || s.title || `#${n}`).toLowerCase() : `missing#${n}`; }).join('|')}]`);
}

export function sentencePieces(changed: ChangedPiece[], sources?: { before: SourceRef[]; after: SourceRef[] }): ChangedPiece[] {
  return changed.map((c) => {
    if (c.before == null || c.after == null) return c;
    const b = sentences(c.before).map((x) => x.trim()), a = sentences(c.after).map((x) => x.trim());
    const bKeys = b.map((x) => byWork(x, sources?.before)), aKeys = a.map((x) => byWork(x, sources?.after));
    const added = a.filter((_, i) => !bKeys.includes(aKeys[i])), removed = b.filter((_, i) => !aKeys.includes(bKeys[i]));
    return { ...c, before: removed.length ? removed.join(' ') : null, after: added.length ? added.join(' ') : null };
  }).filter((c) => c.before != null || c.after != null);
}

/** An excerpt overlaps changed text if either contains the other, sentence by sentence (excerpts may be clipped). */
// The gate quotes sentences without their citation numbers; changed text keeps them, sometimes mid-
// sentence ("Tiamat's name;[19][24] whether…"). Compare both without them (found on Dragon, 27 Dec).
const noMarkers = (s: string) => s.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '');
function overlaps(excerpt: string, changedText: string | null): boolean {
  if (!changedText) return false;
  const text = noMarkers(changedText);
  const ex = noMarkers(excerpt).replace(/[.…]+$/, '').trim();
  if (quoteFound(ex, text)) return true;
  return sentences(text).some((s) => { const t = s.replace(/[.…]+$/, '').trim(); return t.length >= 12 && quoteFound(t, ex); })
    || sentences(ex).some((s) => { const t = s.replace(/[.…]+$/, '').trim(); return t.split(/\s+/).length >= 5 && quoteFound(t, text); });
}

/** Does this problem sit in, or quote, text the change wrote? (Then it is the change's problem.) */
export function touchesChange(i: GateIssue, changed: ChangedPiece[], side: 'after' | 'before' = 'after'): boolean {
  // In a changed section, a problem with a quoted sentence is the change's only if that sentence is one the change wrote.
  const piece = changed.find((c) => c.id === i.path);
  if (piece) {
    if (i.excerpt) { if (overlaps(i.excerpt, piece[side])) return true; }
    else {
      // No excerpt: judge by the passages the reason quotes; with none, fail safe (the change's).
      const quoted = [...i.reason.matchAll(/"([^"]{12,})"/g)].map((m) => m[1]).filter((q) => q.trim().split(/\s+/).length >= 5);
      if (!quoted.length || quoted.some((q) => overlaps(q, piece[side]))) return true;
    }
  }
  // A quote ties a problem to the change only if it is a real passage (five words or more): a short
  // shared phrase such as "dragon bones" does not (found on Dragon, 26 Dec).
  const quotes = [...`${i.reason} ${i.excerpt ?? ''}`.matchAll(/"([^"]{12,})"/g)].map((m) => m[1]);
  if (i.excerpt) quotes.push(i.excerpt);
  const passages = quotes.filter((q) => q.trim().split(/\s+/).length >= 5);
  return passages.some((q) => changed.some((c) => { const t = c[side]; return !!t && quoteFound(q.replace(/[.…]+$/, ''), t); }));
}

const dedupe = (xs: GateIssue[]) => [...new Map(xs.map((i) => [issueKey(i), i])).values()];

/**
 * The gate rule for a change (Mike, 26 Dec; logged in release_log as a gate rule change):
 *  - a new report needs a full pass: every problem blocks;
 *  - for a live report, a problem in text the change wrote blocks, from either of the two runs;
 *  - anything the change contradicts elsewhere on the page, and untouched text that still relies on
 *    something the change removed, blocks (the fresh conflict check);
 *  - a check that could not run on changed text blocks; a source that still cannot be read after a
 *    retry needs Mike's sign-off on that claim;
 *  - problems in untouched text do not block this change, but are listed worst first ("still open")
 *    and false or contradictory ones go to the top of the fix list.
 */
export function judgeChange(o: {
  isNewReport: boolean; changed: ChangedPiece[]; runs: GateIssue[][]; baseline: GateIssue[];
  conflicts: { status: 'checked' | 'unsure'; problems: ChangeConflict[] } | null; softFails: SoftFail[];
}): RunResult {
  const all = dedupe(o.runs.flat());
  if (o.isNewReport) {
    const cnr = all.filter((i) => i.check === 'check_could_not_run');
    return { verdict: cnr.length ? 'could_not_run' : all.length ? 'fail' : 'pass', fixed: [], newFailures: worstFirst(all), stillOpen: [], softFails: o.softFails };
  }
  const mine = all.filter((i) => touchesChange(i, o.changed));
  const conflictIssues: GateIssue[] = [];
  if (o.conflicts) {
    if (o.conflicts.status !== 'checked') conflictIssues.push({ check: 'check_could_not_run', path: '@change', where: 'The change and the rest of the page', reason: 'The checker could not finish comparing the change with the rest of the page.' });
    for (const p of o.conflicts.problems) {
      const piece = o.changed.find((c) => c.id === p.id);
      if (!p.verified) { conflictIssues.push({ check: 'check_could_not_run', path: p.id || '@change', where: piece?.label ?? 'The change', reason: `The checker reported that the change ${p.kind === 'dangling' ? 'left text pointing at something removed' : 'contradicts the page'}, but its quotes could not be found: ${p.reason}` }); continue; }
      conflictIssues.push(p.kind === 'dangling'
        ? { check: 'dangling_reference', path: p.id, where: p.where || 'Elsewhere on the page', excerpt: p.other_quote, reason: `${p.reason} Still on the page: "${p.other_quote}". Removed: "${p.changed_quote}".` }
        : { check: 'change_conflict', path: p.id, where: piece?.label ?? p.id, excerpt: p.changed_quote, reason: `${p.reason} Changed text: "${p.changed_quote}". Elsewhere (${p.where}): "${p.other_quote}".` });
    }
  } else {
    conflictIssues.push({ check: 'check_could_not_run', path: '@change', where: 'The change and the rest of the page', reason: 'The conflict check did not run.' });
  }
  const newFailures = worstFirst(dedupe([...mine, ...conflictIssues]));
  const mineKeys = new Set(mine.map(issueKey));
  const allKeys = new Set(all.map(issueKey));
  const fixed = worstFirst(o.baseline.filter((i) => touchesChange(i, o.changed, 'before') && !allKeys.has(issueKey(i))));
  const fixedKeys = new Set(fixed.map(issueKey));
  const stillOpen = worstFirst(dedupe([...all, ...o.baseline].filter((i) => !mineKeys.has(issueKey(i)) && !fixedKeys.has(issueKey(i)) && !touchesChange(i, o.changed))));
  const verdict: Verdict = newFailures.some((i) => i.check === 'check_could_not_run') ? 'could_not_run' : newFailures.length ? 'fail' : stillOpen.length ? 'improves' : 'pass';
  return { verdict, fixed, newFailures, stillOpen, softFails: o.softFails };
}

/** R131 1: the sentences just before and after a fault's text, from the field it is in. */
export function neighboursIn(v: Version): (i: GateIssue) => { before?: string; after?: string } | null {
  const fields = shownFields(v);
  return (i) => {
    const text = fields.get(i.path)?.text;
    const head = i.excerpt?.replace(/[.…]+$/, '').slice(0, 60);
    if (!text || !head) return null;
    const list = sentences(text);
    const at = list.findIndex((s) => s.includes(head));
    return at < 0 ? null : { before: list[at - 1], after: list[at + 1] };
  };
}

/** The sentences of changed text: a question containing any of them is about the change. */
export function changeNeedles(changed: ChangedPiece[]): string[] {
  const out = new Set<string>();
  for (const c of changed) for (const t of [c.after, c.before]) {
    if (!t) continue;
    out.add(t.slice(0, 150));
    for (const s of t.split(/(?<=[.!?])\s+/)) if (s.length >= 30) out.add(s.slice(0, 150));
  }
  return [...out];
}

/**
 * One gate run on a candidate, as the database froze it, under the rule above. Changed text is
 * checked twice, each time fresh and section by section; untouched text reuses stored answers only
 * for an identical question (same text, source passages, model and instructions). The conflict check
 * is always fresh. Unreadable sources cited by changed text are fetched again before they become
 * sign-offs.
 */
export async function gateCandidate(cand: Version & { isNewReport: boolean }, live: Version | null, opts: GateDepsLite & {
  askFresh: AskModel; refetch?: (url: string) => Promise<unknown>;
  /** The conflict check against the whole page: always a fresh question, never a reused answer (Mike, 27 Dec). Defaults to askFresh. */
  askConflicts?: AskModel;
  /** Why a removed section was removed (e.g. misplaced, not false): the conflict check is told. */
  removalReasons?: Record<string, string>;
  /** The name saved with this run's proofs, shown when a later run reuses them (R108 1). */
  runId?: string;
  /** R130 3: ask whether each new fault of the checker's own judgement would mislead a reader about something that
   * matters; the ones that wouldn't are noted, not blocking. Off unless set. */
  matters?: boolean;
  /** R130 1: reading records (only if Mike allows them): a sentence read in full and supported is not a sign-off. */
  readings?: Reading[];
}): Promise<RunResult> {
  const isNew = cand.isNewReport || !live;
  // Sentences are compared by the works they cite, not their numbers (removing a source renumbers the rest).
  const shownSources = (v: Version) => applyEdits(v.report, parsePlan(v.plan).edits).synthesized_output.sources ?? [];
  const changed: ChangedPiece[] = sentencePieces(versionChanges(isNew ? null : live, cand).map((c) => ({ id: c.path, label: c.where, before: c.before, after: c.after,
    ...(c.after == null && opts.removalReasons?.[c.path] ? { why: opts.removalReasons[c.path] } : {}) })),
  isNew || !live ? undefined : { before: shownSources(live), after: shownSources(cand) });
  const needles = changeNeedles(changed);
  const ask: AskModel = (system, user) => (isNew || needles.some((n) => user.includes(n)) ? opts.askFresh(system, user) : opts.ask(system, user));
  const isolate = (p: string) => changed.some((c) => c.id === p);
  const run = () => gateVersion(cand, { ...opts, ask, isolate });
  const a = await run();
  const citedByChange = (n: number) => changed.some((c) => c.after && citations(c.after).includes(n));
  const unreadMine = (u: SoftFail) => isNew || (u.key.startsWith(IDENTITY_KEY) ? citedByChange(Number(u.key.slice(IDENTITY_KEY.length).split('|')[0]))
    : changed.some((c) => c.after && quoteFound(u.claim.replace(/[.…]+$/, ''), c.after)));
  if (opts.refetch) for (const u of a.unread.filter(unreadMine)) if (u.url) await opts.refetch(u.url).catch(() => null);
  const b = await run();
  const base = isNew ? { issues: [], unread: [] } : await gateVersion(live!, { ...opts, ask: opts.ask });
  const knownUnread = new Set(base.unread.map((u) => u.key));
  const unreadB = new Set(b.unread.map((u) => u.key));
  // A source counts as unreadable only if the retry (run b) could not read it either.
  // A claim the live page already had unread is not new. An identity sign-off (its key holds the source, not a
  // claim's words) is shown whenever the change cites that source, even if the live page had the same doubt (R96 1).
  const softFails = [...new Map(a.unread.filter((u) => unreadB.has(u.key)).concat(b.unread).filter(unreadMine)
    .filter((u) => isNew || u.key.startsWith(IDENTITY_KEY) || !knownUnread.has(u.key)).map((u) => [u.key, u])).values()];
  const oldUnread = b.unread.filter((u) => !unreadMine(u)).map((u): GateIssue => ({ check: 'check_could_not_run', path: '@sources', where: u.source, excerpt: u.claim, reason: u.key.startsWith(IDENTITY_KEY) ? `The checker could not confirm the link is the cited work (${u.source}); recorded, not part of this change.` : `The cited source could not be read (${u.source}); recorded, not part of this change.` }));
  let conflicts: { status: 'checked' | 'unsure'; problems: ChangeConflict[] } | null = null;
  if (!isNew) {
    const plan = parsePlan(cand.plan);
    const page = [...shownFields(cand).values()].map((f) => ({ label: f.where, text: f.text }));
    for (const c of cand.cards) if (!plan.hideEntities.includes(c.slug) && (c.context || c.bio)) page.push({ label: `Card: ${c.name}`, text: (c.context || c.bio)! });
    if (!plan.hideAudio && cand.report.audio_script) page.push({ label: 'Audio script', text: cand.report.audio_script });
    try { conflicts = await checkChangeConflicts(opts.askConflicts ?? opts.askFresh, changed, page); } catch { conflicts = { status: 'unsure', problems: [] }; }
  }
  // R108 1: only what both runs proved is saved; failures never are.
  if (opts.proofMemory && a.proofs && b.proofs) {
    const rec = { run: opts.runId ?? new Date().toISOString(), at: new Date().toISOString() };
    // A proof still in date keeps its date (reuse does not renew it); an expired one is saved afresh (R109 A2).
    for (const k of provedByBoth(a.proofs, b.proofs)) if (!inDate(opts.proofMemory.get(k))) opts.proofMemory.put(k, rec);
  }
  const read = applyReadings(softFails, opts.readings ?? []);
  const judged = judgeChange({ isNewReport: isNew, changed, runs: [a.issues, b.issues, oldUnread], baseline: base.issues, conflicts, softFails: read.left });
  const sorted = opts.matters ? withMatters(judged, await sortByWhatMatters(ask, judged.newFailures, neighboursIn(cand)), isNew) : judged;
  const readNotes = read.noted.map((s): Noted => ({ check: 'check_could_not_run', path: '@sources', where: s.source, excerpt: s.claim, reason: `The checker could not read the source; ${s.why}.`, why: s.why }));
  const result = readNotes.length ? { ...sorted, noted: [...(sorted.noted ?? []), ...readNotes] } : sorted;
  return a.reused ? { ...result, reused: a.reused } : result;
}
