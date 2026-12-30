/**
 * The publishing gate: one report in, one pass/fail out, with plain-English
 * reasons. REPORT-ONLY: this module reads and judges; it never writes content.
 *
 * Fail closed: a check that cannot run (unreadable source, failed model call,
 * unparseable reply) is itself a blocker. Pass means every check ran and
 * found nothing.
 */
import { createHash } from 'node:crypto';
import { codeChecks, reusedPassages } from './code-checks';
import { readerFields, type Field } from './fields';
import { cleanSourceText, findQuote, identityEvidence, isLandingPage, keyPassages, quoteFound, quoteWindow, selectPassages } from './passages';
import type { ProofQuote } from './reader-plan';
import { MAX_CHARS } from './fetch-notes';
import { checkCitationIdentity, crossrefLookup, doiOf, type LookupDoi } from '@/lib/research/integrity/citation-identity';
import { citations, clip, sentences, wordCount } from './text';
import { abstractOnly, type SourceText } from './source-text';
import {
  CHECKER_MODEL, checkIdentity, checkIntro, checkNumbers, checkPairs, checkRelevance, checkSupport, checkVersions, classifyUncited,
  type AskModel, type ClaimInput, type PairInput,
} from './checker';
import type { GateIssue, GateResult, ReportRow } from './types';
import { claimProofKey, identityProofKey, inDate, type ProofMemory } from './proof-memory';

export interface GateDeps {
  ask: AskModel;
  fetchSource: (url: string) => Promise<SourceText>;
  /** The DOI registry (Crossref by default): a cited DOI must be registered to the cited work (Mike, 27 Dec). */
  lookupDoi?: LookupDoi;
  /** Other reports, for the reused-passage check. */
  corpus?: ReportRow[];
  /** Parallel checker calls per report. */
  concurrency?: number;
  /** Open items from the fix list (gate_fix_items): recorded repairs never made. Each one blocks. */
  openFixes?: { id: number | string; field: string; error: string }[];
  /**
   * Sections asked about on their own rather than batched with others (Mike, 26 Dec: changed text
   * is checked section by section, so its answer does not depend on what it happened to share a
   * question with).
   */
  isolate?: (path: string) => boolean;
  /** Proof quotes from the plan (R86 2): code checks each is in its source, and the checker is shown it first. */
  proofQuotes?: ProofQuote[];
  /** Proof-quote entries the plan reader could not use (malformed): each blocks (R87 2). */
  proofQuoteErrors?: string[];
  /** What earlier runs proved (R108 1): a remembered part is not asked again, and a remembered source match stands. */
  proofMemory?: ProofMemory;
}

const chunk = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
/** Batches of n, except that isolated items get a question of their own. */
export function batchesOf<T>(xs: T[], n: number, pathOf: (x: T) => string, isolate?: (path: string) => boolean): T[][] {
  if (!isolate) return chunk(xs, n);
  const alone = xs.filter((x) => isolate(pathOf(x)));
  return [...alone.map((x) => [x]), ...chunk(xs.filter((x) => !isolate(pathOf(x))), n)];
}

async function pool<T>(tasks: (() => Promise<T>)[], n: number): Promise<T[]> {
  const out: T[] = new Array(tasks.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (next < tasks.length) { const i = next++; out[i] = await tasks[i](); }
  }));
  return out;
}

/**
 * The fetched page must actually show the cited work: most of the distinctive
 * words of the citation's title must appear in it. A generic landing page or a
 * site's boilerplate is "unreadable", so a reading failure is never reported
 * as the writer's error. Exported for tests.
 */
export function pageShowsCitation(citationTitle: string, page: string): boolean {
  const words = (t: string) => (t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9]{4,}/g) ?? []);
  const want = [...new Set(words(citationTitle))];
  if (!want.length) return true;
  const have = new Set(words(page));
  return want.filter((w) => have.has(w)).length / want.length >= 0.5;
}

/** The reader fields whose cited sentences are checked against their sources; the rest of the short view's are not (R94 3b).
 * The intro is checked too: it is the first thing a reader sees (R104 2). */
export const SOURCE_CHECKED_ROLES: readonly string[] = ['body', 'culture', 'list_item', 'intro'];
const stripMarkers = (s: string) => s.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '').trim();

/**
 * The words a source's marker is attached to, when a sentence cites different
 * sources for different parts: "Funes's 2008 statement [3] and the 2014 book [4]
 * are primary sources." gives [3] "Funes's 2008 statement" and [4] "and the 2014
 * book are primary sources." (the last group also owns the rest of the sentence).
 * Null when every marker sits at the end: then each source answers for the whole.
 * Bug F09: both sources were asked to support the whole sentence. Exported for tests.
 */
export function citedPart(sentence: string, n: number): string | null {
  const groups: { nums: number[]; text: string }[] = [];
  let last = 0;
  let pending = '';
  for (const m of sentence.matchAll(/\s*\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g)) {
    const seg = sentence.slice(last, m.index).trim();
    last = (m.index ?? 0) + m[0].length;
    const nums = citations(m[0]);
    if (seg || !groups.length) groups.push({ nums, text: `${pending}${seg}` }); else groups[groups.length - 1].nums.push(...nums);
    pending = '';
  }
  const tail = sentence.slice(last).trim();
  if (groups.length < 2 && !/[a-z0-9]/i.test(tail)) return null;
  if (groups.length < 2) return null;
  const tailText = /[a-z0-9]/i.test(tail) ? tail : '';
  const i = groups.findIndex((g) => g.nums.includes(n));
  if (i < 0) return null;
  const part = i === groups.length - 1 ? `${groups[i].text} ${tailText}`.trim() : groups[i].text;
  return part.replace(/^[,;:]\s*/, '').replace(/\s+([.,;:!?])/g, '$1').trim() || null;
}
/**
 * Every cited part of a sentence with its own sources (Mike, 27 Dec). A sentence with one group of
 * citations is one part (the whole sentence). With several, each part runs up to its citation and the
 * last part takes the text after it, so text after a repeated citation is its own part too.
 */
export function citedParts(sentence: string): { nums: number[]; text: string | null }[] {
  const groups: { nums: number[]; text: string }[] = [];
  let last = 0;
  for (const m of sentence.matchAll(/\s*\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g)) {
    const seg = sentence.slice(last, m.index).trim();
    last = (m.index ?? 0) + m[0].length;
    const nums = citations(m[0]);
    if (seg || !groups.length) groups.push({ nums, text: seg }); else groups[groups.length - 1].nums.push(...nums);
  }
  if (groups.length < 2) return [{ nums: [...new Set(citations(sentence))], text: null }];
  const tail = sentence.slice(last).trim();
  return groups.map((g, i) => {
    const t = i === groups.length - 1 && /[a-z0-9]/i.test(tail) ? `${g.text} ${tail}` : g.text;
    return { nums: [...new Set(g.nums)], text: t.replace(/^[,;:]\s*/, '').replace(/\s+([.,;:!?])/g, '$1').trim() || null };
  });
}
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 200);

export function contentHash(r: ReportRow): string {
  return createHash('sha256').update(JSON.stringify(readerFields(r).map((f) => [f.path, f.text])) + JSON.stringify(r.synthesized_output.sources ?? [])).digest('hex');
}

export async function runGate(r: ReportRow, deps: GateDeps): Promise<GateResult> {
  const { ask, fetchSource } = deps;
  const conc = deps.concurrency ?? 6;
  const o = r.synthesized_output;
  const title = o.title || r.title;
  const fields = readerFields(r);
  const code = codeChecks(r);
  const blockers: GateIssue[] = [...code.blockers];
  for (const f of deps.openFixes ?? []) blockers.push({ check: 'open_fix_item', path: f.field, where: `Fix list item ${f.id}`, reason: `A recorded repair has not been made: ${f.error}` });
  const notes: GateIssue[] = [...code.notes, ...(deps.corpus ? reusedPassages(r, deps.corpus) : [])];
  const couldNot = (path: string, where: string, reason: string, excerpt?: string) =>
    blockers.push({ check: 'check_could_not_run', path, where, reason, ...(excerpt ? { excerpt: clip(excerpt) } : {}) });

  // ── Sources: fetch each link once ─────────────────────────────────────────
  const sources = o.sources ?? [];
  const fetched = await pool(sources.map((s) => async () => (s.url && /^https?:\/\//i.test(s.url) ? fetchSource(s.url) : null)), 8);
  sources.forEach((s, i) => {
    const f = fetched[i];
    if (f?.verdict === 'dead') blockers.push({ check: 'dead_link', path: `sources.${i}.url`, where: `Source [${i + 1}]: ${clip(s.title ?? '', 80)}`, reason: `The link is broken (HTTP ${f.status}).`, excerpt: s.url ?? undefined });
  });

  // ── Cited claims, grouped by source ───────────────────────────────────────
  // One claim per cited part of a sentence: each part must be supported by one of its own sources.
  interface Claim { id: string; field: Field; sentence: string; part: string | null; nums: number[] }
  const claims: Claim[] = [];
  // A field is checked once even when it has two roles: with no overview or quick brief, the research summary is also the intro.
  const checkedPaths = new Set<string>();
  for (const f of fields.filter((f) => SOURCE_CHECKED_ROLES.includes(f.role) && !checkedPaths.has(f.path) && checkedPaths.add(f.path))) {
    for (const s of sentences(f.text)) {
      for (const p of citedParts(s)) {
        const nums = p.nums.filter((n) => n >= 1 && n <= sources.length);
        if (nums.length) claims.push({ id: `${claims.length + 1}`, field: f, sentence: s, part: p.text, nums });
      }
    }
  }
  const verdicts = new Map<string, { n: number; verdict: 'supported' | 'contradicted' | 'not_supported' | 'unsure'; reason: string }[]>();
  const readable = new Map<number, { text: string; title: string }>();
  const shownTo = new Map<string, string[]>();   // "claim:source" -> the passages the checker was shown
  const proved = new Set<string>();               // "claim:source" pairs the plan gave a proof quote for
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
  const BAD_PROOF = 'its proof quote is not in the source';
  const cutSources = new Set<number>();
  // R108 1: proofs remembered from earlier runs, and what this run proves (saved only when both runs agree).
  const memory = deps.proofMemory;
  const remembered = new Set<string>();           // "claim:source" pairs passed on a remembered proof
  const identityKnown = new Set<number>();        // sources whose match is remembered
  const sawMatch = new Set<number>();             // sources a support answer in this run matched
  const reaskMatched = new Set<number>();         // sources the second identity question matched
  const identityDoubt = new Map<number, string>(); // remembered sources this run's checker called a different work (R109 A3)
  const claimKeys = new Map<string, string>();    // "claim:source" -> its proof key
  const identityKeys = new Map<number, string>();
  const reuse = { claims: 0, identities: 0, runs: new Set<string>() };
  // Every proof quote must serve a sentence that cites its source (R87 2): one that matches nothing, or a source
  // the sentence does not cite, or several different sentences, blocks, so an edit cannot silently orphan it.
  // The same sentence repeated in the short and full views counts as one.
  for (const e of deps.proofQuoteErrors ?? []) blockers.push({ check: 'proof_quote_unmatched', path: '@proof_quotes', where: 'Proof quotes', reason: e });
  for (const q of deps.proofQuotes ?? []) {
    const hits = new Set(claims.filter((c) => norm(stripMarkers(c.sentence)).includes(norm(stripMarkers(q.claim)))).map((c) => norm(stripMarkers(c.sentence))));
    const cited = new Set(claims.filter((c) => c.nums.includes(q.source) && norm(stripMarkers(c.sentence)).includes(norm(stripMarkers(q.claim)))).map((c) => norm(stripMarkers(c.sentence))));
    const why = !hits.size ? 'matches no sentence on the page' : !cited.size ? `matches a sentence that does not cite source [${q.source}]` : cited.size > 1 ? `matches ${cited.size} different sentences; make the claim text longer` : null;
    if (why) blockers.push({ check: 'proof_quote_unmatched', path: '@proof_quotes', where: 'Proof quotes', reason: `A proof quote ${why}: "${clip(q.claim, 120)}"`, excerpt: clip(q.quote) });
  }
  const proofsFor = (c: Claim, n: number) => (deps.proofQuotes ?? []).filter((q) => q.source === n && norm(stripMarkers(c.sentence)).includes(norm(stripMarkers(q.claim))));
  const tasks: (() => Promise<void>)[] = [];
  const wrongSource = new Set<number>();
  // R94 3a: "unsure" whether a page is the cited work is not "wrong". Each answer is kept; a source that was
  // never called a different work but not confirmed either is asked again after the support questions.
  const identityUnsure = new Map<number, string>();
  // Is each cited work the work at its link, and does it exist? A DOI that is not registered, or belongs
  // to another work, or a readable page with neither the cited title nor an author, always blocks.
  // A registry that does not answer needs Mike's sign-off (Mike, 27 Dec).
  const idents = await pool(sources.map((s, i) => async () => {
    const st = fetched[i];
    if (!s.url || !/^https?:\/\//i.test(s.url) || st?.verdict === 'dead') return null;
    if (!doiOf(s.url) && st?.text && isLandingPage(s.url, st.text)) return null; // the landing-page check reports it
    return checkCitationIdentity(s, { // Tests never reach the real registry: without a stand-in it counts as not answering (sign-off, not a pass).
    lookupDoi: deps.lookupDoi ?? (process.env.VITEST ? async () => 'unavailable' as const : crossrefLookup), pageText: st?.text ? cleanSourceText(st.text) : null, pageTitle: st?.title ?? null });
  }), 6);
  idents.forEach((r, i) => {
    if (!r) return;
    const where = `Source [${i + 1}]: ${clip(sources[i].title ?? '', 80)}`;
    if (r.status === 'not_found' || r.status === 'mismatch') {
      wrongSource.add(i + 1);
      blockers.push({ check: r.status === 'not_found' ? 'citation_not_found' : 'citation_mismatch', path: `sources.${i}.url`, where, reason: r.reason, excerpt: sources[i].url ?? undefined });
    } else if (r.status === 'unchecked' && doiOf(sources[i].url)) {
      couldNot(`sources.${i}.url`, where, `source [${i + 1}] could not be read: ${r.reason}`);
    }
  });
  for (let n = 1; n <= sources.length; n++) {
    const mine = claims.filter((c) => c.nums.includes(n));
    if (!mine.length) continue;
    const s = sources[n - 1];
    const st = fetched[n - 1];
    if (!st?.text || !pageShowsCitation(s.title ?? '', `${st.title ?? ''} ${st.text}`)) {
      const why = !s.url ? 'it has no link' : st?.text ? 'the page at the link does not show the cited work (it may need a browser, or be a landing page)' : st?.why_unreadable ?? 'it could not be read';
      for (const c of mine) verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), { n, verdict: 'unsure', reason: `source [${n}] could not be read: ${why}` }]);
      continue;
    }
    // A landing, catalogue or home page is not the work: the link is the problem, and claims cited to it
    // cannot be checked there (Mike, 27 Dec).
    if (s.url && isLandingPage(s.url, st.text)) {
      wrongSource.add(n);
      if (!blockers.some((b) => b.path === `sources.${n - 1}.url` && b.check === 'wrong_source')) {
        blockers.push({ check: 'wrong_source', path: `sources.${n - 1}.url`, where: `Source [${n}]: ${clip(s.title ?? '', 80)}`, reason: 'The link is a landing, catalogue or home page, not the cited work.', excerpt: s.url });
      }
      for (const c of mine) verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), { n, verdict: 'unsure', reason: `source [${n}] could not be read: the link is a landing or catalogue page, not the work` }]);
      continue;
    }
    const text = cleanSourceText(st.text);
    readable.set(n, { text, title: s.title ?? '' });
    if (memory) {
      identityKeys.set(n, identityProofKey({ source: s, text, model: CHECKER_MODEL }));
      const rec = inDate(memory.get(identityKeys.get(n)!));
      if (rec) { identityKnown.add(n); reuse.identities++; reuse.runs.add(rec.run); }
    }
    if (st.cut && !cutSources.has(n)) {
      cutSources.add(n);
      notes.push({ check: 'source_cut', path: `sources.${n - 1}.url`, where: `Source [${n}]: ${clip(s.title ?? '', 80)}`, reason: `Only the first ${MAX_CHARS.toLocaleString('en-US')} characters of this source were read; anything after that was not checked.` });
    }
    // Proof quotes (R86 2): code checks the words are in this source, letter for letter; a missing one blocks
    // and the claim is not asked about. A found one is shown to the checker first, in context.
    const asked: Claim[] = [];
    const proofShown = new Map<string, string[]>();
    for (const c of mine) {
      const pqs = proofsFor(c, n);   // a sentence may carry several quotes from one source, one per fact
      if (memory) claimKeys.set(`${c.id}:${n}`, claimProofKey({ sentence: c.sentence, part: c.part, source: s, text, proofQuotes: pqs.map((q) => q.quote), model: CHECKER_MODEL }));
      // A remembered proof stands only with its source's remembered match; proof quotes are still checked by code first.
      const rec = memory && identityKnown.has(n) && pqs.every((q) => findQuote(text, q.quote) >= 0) ? inDate(memory.get(claimKeys.get(`${c.id}:${n}`)!)) : undefined;
      if (rec) {
        if (pqs.length) proved.add(`${c.id}:${n}`);
        remembered.add(`${c.id}:${n}`); reuse.claims++; reuse.runs.add(rec.run);
        verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), { n, verdict: 'supported', reason: `proved in an earlier run (${rec.run})` }]);
        continue;
      }
      if (!pqs.length) { asked.push(c); continue; }
      proved.add(`${c.id}:${n}`);
      const found = pqs.map((q) => ({ q, at: findQuote(text, q.quote) }));
      const missing = found.filter((f) => f.at < 0);
      if (missing.length) {
        for (const m of missing) blockers.push({ check: 'proof_quote_not_found', path: c.field.path, where: c.field.where, reason: `The proof quote for source [${n}] is not in the source: "${clip(m.q.quote, 160)}"`, excerpt: clip(stripMarkers(c.sentence)) });
        verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), { n, verdict: 'not_supported', reason: BAD_PROOF }]);
        continue;
      }
      proofShown.set(c.id, found.map((f) => quoteWindow(text, f.at, f.q.quote)));
      asked.push(c);
    }
    for (const batch of batchesOf(asked, 6, (c) => c.field.path, deps.isolate)) {
      tasks.push(async () => {
        const inputs: ClaimInput[] = batch.map((c) => {
          const part = c.part;
          const want = part ?? stripMarkers(c.sentence);
          const base = selectPassages(text, want).map((p) => p.text);
          // Plus passages holding the claim's names and numbers anywhere in a long source (Mike, 27 Dec).
          const extra = keyPassages(text, want).filter((x) => !base.some((b) => b.includes(x.slice(50, 150))));
          const proof = proofShown.get(c.id) ?? [];
          const passages = [...proof, ...[...base, ...extra].filter((x) => !proof.some((p) => p.includes(x.slice(50, 150))))];
          shownTo.set(`${c.id}:${n}`, passages);
          return { id: c.id, claim: stripMarkers(c.sentence), part, passages };
        });
        try {
          const res = await checkSupport(ask, { n, title: s.title, author: s.author, year: s.year, page_or_section: s.page_or_section, abstract_only: abstractOnly(text) }, `${st.title ?? ''}\n${text.slice(0, 1500)}`, inputs, text);
          // A remembered match stands until the citation or the fetched text changes (R108 1).
          // A "mismatch" may be a real citation slip earlier matches missed (R109 A3): one sign-off for the source, below.
          if (identityKnown.has(n)) { if (res.identity === 'mismatch' && !identityDoubt.has(n)) identityDoubt.set(n, res.identity_reason || 'mismatch'); } else if (res.identity === 'mismatch') {
            wrongSource.add(n);
            if (!blockers.some((b) => b.path === `sources.${n - 1}.url` && b.check === 'wrong_source')) {
              blockers.push({ check: 'wrong_source', path: `sources.${n - 1}.url`, where: `Source [${n}]: ${clip(s.title ?? '', 80)}`, reason: `The link goes to a different work: ${res.identity_reason}`, excerpt: s.url ?? undefined });
            }
          } else if (res.identity === 'unsure' && !identityUnsure.has(n)) identityUnsure.set(n, res.identity_reason || 'unsure');
          else if (res.identity === 'match') sawMatch.add(n);
          for (const c of res.claims) verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), { n, verdict: c.verdict, reason: c.reason }]);
        } catch (e) {
          for (const c of batch) verdicts.set(c.id, [...(verdicts.get(c.id) ?? []), { n, verdict: 'unsure', reason: `checking source [${n}] failed: ${errMsg(e)}` }]);
        }
      });
    }
  }

  // ── Headings, pull quotes, overview explanations, teasers ─────────────────
  const pairs: PairInput[] = [];
  for (const f of fields) {
    if (!f.pairedBody?.trim()) continue;
    const kind = f.role === 'heading' ? 'heading' : f.role === 'pullquote' ? 'pull quote' : f.path.startsWith('@overview_findings') ? 'overview explanation' : 'debate teaser';
    pairs.push({ id: f.path, kind, short: f.text, body: f.pairedBody });
  }
  for (const batch of batchesOf(pairs, 8, (p) => p.id, deps.isolate)) {
    tasks.push(async () => {
      try {
        for (const p of await checkPairs(ask, batch)) {
          const f = fields.find((x) => x.path === p.id)!;
          if (p.verdict === 'matches') continue;
          if (p.verdict === 'unsure') couldNot(f.path, f.where, `The checker could not tell whether this matches its text: ${p.reason}`, f.text);
          else blockers.push({ check: p.verdict === 'overstated' ? 'overstated' : 'heading_mismatch', path: f.path, where: f.where, reason: p.reason, excerpt: clip(f.text) });
        }
      } catch (e) { for (const p of batch) couldNot(p.id, fields.find((x) => x.path === p.id)?.where ?? p.id, `Heading/quote check failed: ${errMsg(e)}`); }
    });
  }

  // ── Short versions vs the full report ─────────────────────────────────────
  // Debate teasers summarise the whole debate, so they are checked against the whole report too (bug BF02).
  const shortPieces = fields.filter((f) => f.role === 'intro' || f.path.startsWith('@overview_findings') || f.path === '@quick_brief' || f.path.startsWith('where_it_stands') || f.path.startsWith('key_findings')
    || f.path === '@overview_advocate_summary' || f.path === '@overview_skeptic_summary')
    .map((f) => ({ id: f.path, label: f.where, text: f.text }));
  const full = fields.filter((f) => f.role === 'body' && !f.path.startsWith('@')).map((f) => `[${f.where}]\n${f.text}`).join('\n\n');
  if (shortPieces.length) {
    tasks.push(async () => {
      try {
        const v = await checkVersions(ask, shortPieces, full);
        if (v.status !== 'checked') couldNot('@versions', 'Short versions', 'The checker could not finish comparing the short versions with the full report.');
        for (const c of v.conflicts) {
          const f = fields.find((x) => x.path === c.id);
          if (c.verified) blockers.push({ check: 'versions_disagree', path: c.id, where: f?.where ?? c.id, reason: `${c.reason} Short version: "${clip(c.short_quote, 120)}". Full report: "${clip(c.full_quote, 120)}".` });
          else couldNot(c.id, f?.where ?? c.id, `The checker reported a contradiction but its quotes could not be found in the text: ${c.reason}`);
        }
      } catch (e) { couldNot('@versions', 'Short versions', `Version check failed: ${errMsg(e)}`); }
    });
  }

  // ── Intro clarity ─────────────────────────────────────────────────────────
  // The opening a reader sees: title, intro and the background section under it (bug I4).
  const intro = fields.find((f) => f.role === 'intro');
  const background = fields.find((f) => f.path === '@origin_context')?.text ?? null;
  if (intro) {
    tasks.push(async () => {
      try {
        const { missing, found } = await checkIntro(ask, title, intro.text, background);
        const shown = (['who', 'when', 'where'] as const).map((k) => (found[k].length ? `${k}: ${found[k].map((q) => `"${clip(q, 60)}"`).join(', ')}` : `nothing for ${k}`)).join('; ');
        if (missing.length) blockers.push({ check: 'unclear_intro', path: intro.path, where: intro.where, reason: `From the opening (title, intro${background ? ' and background' : ''}) a new reader cannot tell ${missing.join(', ').replace('where', 'where (and place matters here)')}. Found: ${shown}.`, excerpt: clip(intro.text) });
      } catch (e) { couldNot(intro.path, intro.where, `Intro check failed: ${errMsg(e)}`); }
    });
  }

  // ── Dates and numbers, across everything a reader sees ───────────────────
  const everything = fields.filter((f) => !['title', 'heading'].includes(f.role)).map((f) => `[${f.where}]\n${f.text}`).join('\n\n');
  tasks.push(async () => {
    try {
      const v = await checkNumbers(ask, everything);
      if (v.status !== 'checked') couldNot('@numbers', 'Dates and numbers', 'The checker could not finish checking the dates and numbers.');
      for (const i of v.issues) {
        const f = fields.find((x) => quoteFound(i.quote, x.text)) ?? fields.find((x) => i.other_quote && quoteFound(i.other_quote, x.text));
        const words = `"${clip(i.quote, 120)}"${i.other_quote ? ` vs "${clip(i.other_quote, 120)}"` : ''}`;
        if (i.verified) blockers.push({ check: 'numbers_wrong', path: f?.path ?? '@numbers', where: f?.where ?? 'Dates and numbers', reason: `${i.reason} ${words}.` });
        else couldNot(f?.path ?? '@numbers', f?.where ?? 'Dates and numbers', `The checker reported a date or number problem but its words could not be found in the text: ${i.reason} ${words}`);
      }
    } catch (e) { couldNot('@numbers', 'Dates and numbers', `Date and number check failed: ${errMsg(e)}`); }
  });

  // ── Relevance of every finding and culture entry ──────────────────────────
  const topic = `${title}${o.subtitle ? `: ${o.subtitle}` : ''}${r.driving_question ? `\nDriving question: ${r.driving_question}` : ''}`;
  const relItems = fields.filter((f) => /^jaw_drop_layers\.\d+\.content$/.test(f.path) || f.role === 'culture')
    .map((f) => ({ id: f.path, label: f.where, text: clip(f.text, 1200) }));
  for (const batch of batchesOf(relItems, 12, (i) => i.id, deps.isolate)) {
    tasks.push(async () => {
      try {
        for (const v of await checkRelevance(ask, topic, batch)) {
          if (v.verdict === 'on_topic') continue;
          const f = fields.find((x) => x.path === v.id)!;
          if (v.verdict === 'off_topic') blockers.push({ check: 'off_topic', path: f.path, where: f.where, reason: v.reason, excerpt: clip(f.text, 120) });
          else couldNot(f.path, f.where, `The checker could not tell whether this belongs in the report: ${v.reason}`, f.text);
        }
      } catch (e) { for (const i of batch) couldNot(i.id, i.label, `Relevance check failed: ${errMsg(e)}`); }
    });
  }

  // ── Uncited sentences in the body: fact or interpretation? ────────────────
  // Culture entries are already blocked wholesale when uncited (no source, no perspective).
  const uncited: { id: string; field: Field; sentence: string; context: string }[] = [];
  for (const f of fields.filter((f) => f.role === 'body' || f.path.startsWith('key_findings'))) {
    // Context is the whole paragraph, so a summary line is read with the cited lines it introduces (bug F06).
    for (const para of f.text.split(/\n\s*\n/)) {
      for (const s of sentences(para)) {
        if (citations(s).length || wordCount(s) < 6) continue;
        uncited.push({ id: `u${uncited.length + 1}`, field: f, sentence: s, context: clip(para, 1800) });
      }
    }
  }
  for (const batch of batchesOf(uncited, 40, (u) => u.field.path, deps.isolate)) {
    tasks.push(async () => {
      try {
        for (const c of await classifyUncited(ask, batch.map(({ id, sentence, context }) => ({ id, sentence, context })))) {
          if (c.kind === 'interpretation') continue;
          const u = batch.find((x) => x.id === c.id)!;
          if (c.kind === 'fact') blockers.push({ check: 'uncited_fact', path: u.field.path, where: u.field.where, reason: 'Makes a specific claim a reader would rely on, with no citation.', excerpt: clip(u.sentence) });
          else couldNot(u.field.path, u.field.where, 'The checker could not tell whether this uncited sentence is a factual claim.', u.sentence);
        }
      } catch (e) { couldNot('@uncited', 'Uncited sentences', `Uncited-sentence check failed for ${batch.length} sentences: ${errMsg(e)}`); }
    });
  }

  await pool(tasks, conc);

  // ── A source the checker could not place (R94 3a) ─────────────────────────
  // Asked once more, now shown where the page names the author, the year and the title (found by code), not
  // only its first 1,500 characters. "Mismatch" cancels the source as before; still "unsure" makes one
  // sign-off for the source, and the sentence verdicts stand.
  await pool([...identityUnsure].filter(([n]) => !wrongSource.has(n)).map(([n, first]) => async () => {
    const s = sources[n - 1];
    const where = `Source [${n}]: ${clip(s.title ?? '', 80)}`;
    const { text } = readable.get(n)!;
    try {
      const [opening, ...found] = identityEvidence(text, s);
      const r2 = await checkIdentity(ask, { n, title: s.title ?? '', author: s.author, year: s.year, page_or_section: s.page_or_section }, opening, found);
      if (r2.identity === 'match') { reaskMatched.add(n); return; }
      if (r2.identity === 'mismatch') {
        wrongSource.add(n);
        blockers.push({ check: 'wrong_source', path: `sources.${n - 1}.url`, where, reason: `The link goes to a different work: ${r2.identity_reason}`, excerpt: s.url ?? undefined });
        return;
      }
      couldNot(`sources.${n - 1}.url`, where, `source [${n}] could not be confirmed as the cited work: ${r2.identity_reason || first}`, s.url ?? undefined);
    } catch (e) {
      couldNot(`sources.${n - 1}.url`, where, `source [${n}] could not be confirmed as the cited work: the second identity question failed (${errMsg(e)})`, s.url ?? undefined);
    }
  }), conc);

  // ── Several sources for one part, judged together (R86 2) ─────────────────
  // Each source is first judged alone. When two or more readable sources were cited for one part and none
  // supports it alone, they are asked about together: each may cover a different piece of the sentence.
  // R109 A3: a remembered match the checker now calls a different work is one sign-off for the source; its sentences' verdicts stand.
  for (const [n, why] of identityDoubt) {
    const s = sources[n - 1];
    couldNot(`sources.${n - 1}.url`, `Source [${n}]: ${clip(s.title ?? '', 80)}`, `source [${n}] could not be confirmed as the cited work: earlier runs matched it, but this run's checker called it a different work (mismatch): ${why}`, s.url ?? undefined);
  }

  const joint: (() => Promise<void>)[] = [];
  for (const c of claims) {
    const vs = verdicts.get(c.id) ?? [];
    const asked = c.nums.filter((n) => readable.has(n) && !wrongSource.has(n) && shownTo.has(`${c.id}:${n}`));
    if (asked.length < 2 || vs.some((v) => v.verdict === 'supported' || v.verdict === 'contradicted')) continue;
    joint.push(async () => {
      const passages = asked.flatMap((n) => shownTo.get(`${c.id}:${n}`)!.map((p) => `(source [${n}]) ${p}`));
      const titles = asked.map((n) => `[${n}] ${readable.get(n)!.title}`).join('; ');
      try {
        const res = await checkSupport(ask, { n: asked[0], title: `Several cited sources, judged together: ${titles}`, author: null, year: null, page_or_section: null, abstract_only: false },
          '', [{ id: c.id, claim: stripMarkers(c.sentence), part: c.part, passages }], asked.map((n) => readable.get(n)!.text).join('\n'), true);
        // The page start and title here are not one work's, so the identity answer is not used (R87 4); the
        // verdict is. Each source counted must have given at least one quote code finds in that source (R87 3).
        const got = res.claims.find((x) => x.id === c.id);
        const fromEach = asked.every((n) => (got?.quotes ?? []).some((q) => quoteFound(q, readable.get(n)!.text)));
        if (got?.verdict === 'supported' && fromEach) verdicts.set(c.id, [...vs, { n: asked[0], verdict: 'supported', reason: `supported by sources ${asked.map((n) => `[${n}]`).join('')} together` }]);
      } catch { /* the single-source verdicts stand */ }
    });
  }
  await pool(joint, conc);

  // ── Resolve cited claims: pass only if some cited source supports it ──────
  const unsupportedSentences = new Set<string>();
  for (const c of claims) {
    const vs = verdicts.get(c.id) ?? [];
    const good = vs.filter((v) => v.verdict === 'supported' && !wrongSource.has(v.n));
    if (good.length) continue;
    unsupportedSentences.add(`${c.field.path}\u0000${c.sentence}`);
    // A source that contradicts the claim (with its words quoted) makes it false; one that does not cover it
    // is a sourcing problem. Both block (Mike, 27 Dec).
    const against = vs.filter((v) => v.verdict === 'contradicted');
    if (against.length) {
      const partNote0 = c.part ? `The part "${clip(c.part, 160)}": ` : '';
      blockers.push({ check: 'contradicted_by_source', path: c.field.path, where: c.field.where, reason: partNote0 + against.map((v) => `Source [${v.n}]: ${v.reason}`).join(' '), excerpt: clip(stripMarkers(c.sentence)) });
      continue;
    }
    const no = vs.filter((v) => v.verdict === 'not_supported');
    const partNote = c.part ? `The part "${clip(c.part, 160)}": ` : '';
    // With a proof quote the checker saw the supporting words and still found them short: unsupported. Without
    // one, it only says the passages it was shown don't cover the claim: "not found", a different result (R86 2).
    // Both block.
    const withProof = no.some((v) => proved.has(`${c.id}:${v.n}`));
    // A bad proof quote already blocks (proof_quote_not_found): no second item, so the verdict stays "fail" (R87 1).
    if (no.length && no.every((v) => v.reason === BAD_PROOF)) continue;
    if (no.length) blockers.push({ check: withProof ? 'unsupported_claim' : 'not_found', path: c.field.path, where: c.field.where, reason: partNote + no.map((v) => `Source [${v.n}]: ${v.reason}${cutSources.has(v.n) ? ` (only the first ${MAX_CHARS.toLocaleString('en-US')} characters of this source were read)` : ''}`).join(' '), excerpt: clip(stripMarkers(c.sentence)) });
    else couldNot(c.field.path, c.field.where, vs.map((v) => (v.reason.startsWith('source') || v.reason.startsWith('checking') ? v.reason : `source [${v.n}]: ${v.reason}`)).join('; ') || 'no cited source could be checked', stripMarkers(c.sentence));
  }

  // Sentences every cited part of which a readable, matching source supports.
  // What this run proved, for saving when both runs agree (R108 1): a source matched in every answer that
  // judged it (or on the second identity question), and the parts it supported with quotes found by code.
  const matched = (n: number) => !wrongSource.has(n) && !identityDoubt.has(n) && (identityKnown.has(n) || reaskMatched.has(n) || (sawMatch.has(n) && !identityUnsure.has(n)));
  const proofs = { claims: [] as string[], identities: [...identityKeys].filter(([n]) => matched(n)).map(([, k]) => k) };
  for (const c of claims) for (const v of verdicts.get(c.id) ?? []) {
    const k = claimKeys.get(`${c.id}:${v.n}`);
    if (k && v.verdict === 'supported' && matched(v.n) && !remembered.has(`${c.id}:${v.n}`) && !proofs.claims.includes(k)) proofs.claims.push(k);
  }

  const supported = [...new Map(claims.filter((c) => !unsupportedSentences.has(`${c.field.path}\u0000${c.sentence}`))
    .map((c) => [`${c.field.path}\u0000${c.sentence}`, { path: c.field.path, sentence: c.sentence }])).values()];
  return {
    slug: r.slug ?? r.topic, title, pass: blockers.length === 0, blockers, notes, supported,
    ...(memory ? { proofs, reused: { claims: reuse.claims, identities: reuse.identities, runs: [...reuse.runs].sort() } } : {}),
    ran_at: new Date().toISOString(), checker_model: CHECKER_MODEL, content_hash: contentHash(r),
  };
}
