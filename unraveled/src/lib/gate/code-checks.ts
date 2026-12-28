/**
 * Publishing gate, part 1: everything code can check without judgment.
 * No network, no model. Each finding is a blocker unless listed as a note.
 */
import { readerFields, type Field } from './fields';
import { citations, clip, isAbbreviation, normalize, REPAIR_INSTRUCTION, sentences, withoutQuotes, wordCount } from './text';
import type { GateIssue, ReportRow } from './types';
import { orphanQuestions, sourceDetailConflicts, unmatchedNames } from './consistency';

// ── Patterns ────────────────────────────────────────────────────────────────

/** Editor-model chatter, AI self-talk, internal numbers and process talk. */
const LEAKS: [RegExp, string][] = [
  [REPAIR_INSTRUCTION, 'an editor\'s repair instruction pasted into the text'],
  [/\bcorrections?\s+(?:\d+\s+)?(?:is|are|has|have|was|were)\s+already\b|\bcorrection\s+\d+\b|\bcorrection (?:requested|doesn'?t apply|does not apply)\b/i, 'an editor\'s note about corrections'],
  [/\b(?:the )?(?:current )?(?:text|field) already (?:reads|says|contains)\b|\bno change (?:is )?needed\b|\blooking at the corrections\b/i, 'an editor\'s note about the edit'],
  [/\bas an AI\b|\b(?:an?|the) AI (?:research )?(?:tool|model|system|assistant) (?:was|that|has|had|refused|declined|reported|found)\b|\b(?:as|I am) an? (?:large )?language model\b|\bI (?:cannot|can't|am unable to|apologi[sz]e|did not apply)\b/i, 'the AI talking about itself'],
  [/\brefused the assignment\b|\bformal refusal\b|\bresearch tool\b/i, 'a research tool\'s refusal written up as a finding'],
  // Any number attached to confidence or probability, in any wording (25 Dec: "confirmed at confidence 1.00" got through).
  [/\bconfidence(?: level| score| rating| value)?(?:\s*(?:of|at|=|:))?\s*(?:\d+(?:\.\d+)?|\.\d+)\s*%?(?![\d,])|\b\d{1,3}(?:\.\d+)?\s*% (?:confidence|confident|certain(?:ty)?|probability|likely)\b|\bconfidence (?:level|score|rating|value) (?:of |is |was )?(?:very )?(?:high|low|medium|moderate)\b|\b(?:probability|likelihood) (?:of|at|=) (?:0?\.\d+|\d{1,3}\s*%)|\(confidence\b[^)]*\)/i, 'an internal confidence value'],
  [/\b(?:convergence|composite|credibility) score\b|\bscored? (?:at )?\d+(?:\/| out of )100\b|\bscore of \d+\b/i, 'an internal score'],
  [/\bfinding [0-9a-f]{8}\b|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}\b/i, 'an internal ID'],
  [/\b(?:specialist|research) agents?\b|\bour (?:research )?(?:pipeline|agents?)\b|\bthe pipeline\b|\b(?:the )?research (?:assembled|synthesized|compiled) here\b|\bdebate round\b|\bStructural Scoring Matrix\b|\bshared[_ ]elements[_ ]matrix\b/i, 'talk about how the report was produced'],
  [/\b(?:TODO|TBD|FIXME|lorem ipsum)\b|\[citation needed\]|\[(?:source|insert|placeholder)[^\]]*\]/i, 'a placeholder'],
  [/```|\{\s*"[a-z_]+"\s*:|^\s*(?:Note|Editor'?s note)\s*:/im, 'raw data or a note'],
  [/\bhere is the (?:revised|corrected|rewritten|updated)\b|\b(?:revised|corrected) (?:text|version) (?:below|follows)\b/i, 'an editor\'s reply'],
];

/**
 * A published statistical interval is not an internal score: "dated the linen to 1260-1390 AD with
 * at least 95% confidence" (Damon et al., Nature 337, 1989). Only a date or numeric range followed by
 * a confidence level qualifies.
 */
const STAT_INTERVAL = /\b\d{2,4}\s*(?:AD|CE|BC|BCE)?\s*[–-]\s*\d{2,4}\s*(?:AD|CE|BC|BCE)?\s*,?\s*(?:\(?\s*)?with (?:at least )?\d{2}(?:\.\d)?\s*% confidence\b/gi;

/** The first leaked note in a text, if any. */
export function leakIn(text: string): RegExpMatchArray | null {
  for (const [re] of LEAKS) { const m = text.match(re); if (m) return m; }
  return null;
}

/** Text ends on a complete sentence (allowing closing quotes and citation markers). */
const TERMINAL = /[.!?…"'”’)\]]\s*(\[\d+(?:[,\s–-]+\d+)*\]\s*)*$/;

/** First-person plural that is generic human "we", not someone speaking as a group. */
const GENERIC_WE = /\b(?:our (?:(?:current|modern|present|scientific|own) )?(?:understanding|picture|knowledge(?! systems?)|paradigms?|species|planet|world|place)\b|as we (?:understand|know)|we (?:now )?know\b|how we map|if we think|we (?:habitually|typically|commonly|usually) |we see a\b|we do not notice|we have heard|we understand them today|within us|how can we|we would use|we call real)/gi;

/**
 * Broken joins left by automated edits (25 Dec): ".;" ".:" ".," "?," ",," ";;" ".." and a clause that
 * restarts with a capitalised function word after a comma or semicolon ("a trilemma; One of its…").
 */
const GARBLED_PUNCT = /(\S*)([.!?])(?:\[\d+[^\]]*\])*[,;:](?=\s|[a-z])|,,|;;|(?<![.…])\.\.(?![.])(?=\s|$)/g;
const STRAY_CAPITAL = /[;,]\s+(?:One|The|This|That|These|Those|It|Its|In|A|An|And|But|However|Some|Most|Many|For|As|If|When|While|Both|Each|There|Such|We|Our|They|Their)\s/;
function garbled(text: string): string | null {
  for (const m of text.matchAll(GARBLED_PUNCT)) {
    const before = (m[1] ?? '').replace(/[.!?]+$/, '');
    if (m[2] === '.' && (isAbbreviation(before) || /^[A-Z]$|^(?:[A-Z]\.)+[A-Z]$|^al$|^No$|^Vol$/.test(before))) continue;
    const at = m.index ?? 0;
    return text.slice(Math.max(0, at - 50), at + m[0].length + 40);
  }
  const c = text.match(STRAY_CAPITAL);
  if (c) return text.slice(Math.max(0, (c.index ?? 0) - 50), (c.index ?? 0) + 50);
  // The whole field wrapped in quote marks, with no other quotation inside (raw data shown to readers).
  const t = text.trim();
  if (/^["“]/.test(t) && /["”]$/.test(t) && (t.match(/["“”]/g) ?? []).length === 2) return `${t.slice(0, 60)}… (wrapped in stray quote marks)`;
  return repeatedRun(text);
}

/** The same run of 8+ words twice in one field: a replaced sentence left in place next to its replacement. */
function repeatedRun(text: string, n = 8): string | null {
  const words = text.replace(/\[\d+[^\]]*\]/g, ' ').toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const seen = new Map<string, number>();
  for (let i = 0; i + n <= words.length; i++) {
    const key = words.slice(i, i + n).join(' ');
    const first = seen.get(key);
    // Only a repeat close by: a claim restated later to refute it is not garbled.
    if (first != null && i >= first + n && i - (first + n) <= 25) return `“${key}…” appears twice`;
    if (first == null) seen.set(key, i);
  }
  return null;
}

/** Certainty words that need a citation behind them (26 Dec). Negated forms are fine. */
const CERTAINTY = /\b(?:confirmed|documented|proven|proved|verified)\b/i;
const NEGATED_CERTAINTY = /\b(?:not|never|no|nor|cannot|can't|could not|un)\s*(?:been\s+|yet\s+|be\s+|independently\s+|fully\s+|reliably\s+)*(?:confirmed|documented|proven|proved|verified)\b|\bun(?:documented|confirmed|proven|verified)\b|\bno\s+(?:\w+\s+)?(?:documented|confirmed|proven|verified)\b/gi;
const HAS_CITATION = /\[\d+(?:[,\s–-]+\d+)*\]/;
function uncitedCertainty(sentence: string): string | null {
  const s = sentence.replace(NEGATED_CERTAINTY, ' ');
  const m = s.match(CERTAINTY);
  return m && !HAS_CITATION.test(sentence) ? m[0] : null;
}

/** Shared 6-word runs between two entries, as a share of the shorter one. */
function shingleSet(text: string, n = 6): Set<string> {
  const w = text.toLowerCase().replace(/\[\d+[^\]]*\]/g, ' ').match(/[\p{L}\p{N}']+/gu) ?? [];
  const out = new Set<string>();
  for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
  return out;
}
export function sharedShare(a: string, b: string): number {
  const x = shingleSet(a), y = shingleSet(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return common / Math.min(x.size, y.size);
}

/** The report claiming to have done primary research itself ("We Reconstructed…", "our analysis found"). */
const RESEARCH_WE = /\bwe (?:have )?(?:examined|analy[sz]ed|tested|discovered|reconstructed|excavated|sequenced|measured|scored|surveyed|interviewed|confirmed|found that|identified)\b|\bour (?:own )?(?:analysis|research|investigation|dossier|study|studies|findings|data|survey|team|results)\b/i;

const UNVERIFIED = /\b(?:could not|cannot|can ?not|could ?n[o']t) be (?:independently )?(?:verified|confirmed|corroborated|located)\b|\bunable to (?:verify|confirm|locate)\b|\bno (?:verifiable|documented) (?:record|evidence|source)s?\b|\bno record (?:of|exists)\b/i;

const COUNT_IN_PROSE = /\b(?:over |more than |at least |nearly |almost |some )?(\d{1,4})\s+(?:independent |distinct |separate |different |unconnected |cultural |world )?(traditions|cultures|findings)\b/gi;

// Internal labels mixed into traditions_analyzed that are not traditions (the report page no longer shows the list).
const NON_TRADITION_LABELS = new Set([
  'mainstream_academic', 'government_record', 'heterodox_fringe', 'circumstantial_convergence', 'journalistic',
  'western academic', 'reference publishing', 'security studies', 'public conspiracy discourse',
  'documentary source criticism', 'evidentiary epistemology', 'legendary & mythological', 'heterodox & fringe',
  'uap lore', 'academic funding ethics', 'academic institutional history',
]);
export const realTraditions = (list: string[] | undefined) =>
  (list ?? []).filter((t) => !t.includes('_') && !NON_TRADITION_LABELS.has(t.toLowerCase().trim()));

/** Online source types that must carry a working link. */
const ONLINE_TYPES = new Set(['website', 'newspaper', 'government_record', 'archive', 'museum_db', 'journal']);

export const INTRO_MIN_WORDS = 100;
// ── Checks ──────────────────────────────────────────────────────────────────

const issue = (check: GateIssue['check'], f: Pick<Field, 'path' | 'where'>, reason: string, excerpt?: string): GateIssue =>
  ({ check, path: f.path, where: f.where, reason, ...(excerpt ? { excerpt: clip(excerpt) } : {}) });

/** Lowercase word right after a full stop: a spliced edit ("twenty years. and did not"). */
function splice(text: string): string | null {
  for (const m of text.matchAll(/(\S+)\.((?:\[\d+[^\]]*\])*)\s+([a-z][a-z'’]*)\b/g)) {
    const before = m[1];
    if (/\.\.$|…$/.test(before) || isAbbreviation(before) || /\d$/.test(before) || /https?:|www\./i.test(before) || /^[a-z]+\.[a-z]+$/i.test(before)) continue;
    const at = m.index ?? 0;
    return text.slice(Math.max(0, at - 40), at + m[0].length + 30);
  }
  return null;
}

/** `stored`: the report before hides and edits, so a question about hidden material is caught. */
export function codeChecks(r: ReportRow, stored: ReportRow = r): { blockers: GateIssue[]; notes: GateIssue[] } {
  const blockers: GateIssue[] = [];
  const notes: GateIssue[] = [];
  const o = r.synthesized_output;
  const fields = dedupe(readerFields(r));
  const nSources = (o.sources ?? []).length;

  for (const f of fields) {
    const t = f.text.trim();

    // Cut-off / spliced text
    if (!['title', 'heading'].includes(f.role) && wordCount(t) >= 6 && !TERMINAL.test(t)) {
      blockers.push(issue('cut_off', f, 'The text stops mid-sentence.', t.slice(-90)));
    }
    if (!['title', 'heading', 'question'].includes(f.role) && /^[a-z]/.test(t)) {
      blockers.push(issue('cut_off', f, 'The text starts mid-sentence.', t.slice(0, 90)));
    }
    // A citation between two sentences ("…rhinoceros. [22] Von…"): which sentence it supports is unclear (Mike, 27 Dec).
    for (const m of t.matchAll(/[.!?]["”’)]?\s+(\[\d+(?:\s*[,–-]\s*\d+)*\])\s*[A-Z"“‘(]/g)) {
      blockers.push(issue('citation_position', f, `Citation ${m[1]} stands between two sentences; put it at the end of the sentence it supports.`, t.slice(Math.max(0, (m.index ?? 0) - 60), (m.index ?? 0) + 40)));
    }
    if (!['title', 'heading'].includes(f.role)) {
      const g = garbled(t);
      if (g) blockers.push(issue('garbled_text', f, 'Broken punctuation or a clause that restarts mid-sentence, usually left by an automated edit.', g));
    }
    const sp = splice(t);
    if (sp) blockers.push(issue('cut_off', f, 'Two pieces of text are joined mid-sentence (a sentence starts after a full stop in lower case).', sp));

    // Leaked notes
    const tLeak = t.replace(STAT_INTERVAL, ' ');
    for (const [re, what] of LEAKS) {
      const m = tLeak.match(re);
      if (m) { blockers.push(issue('leaked_notes', f, `Contains ${what}: "${m[0]}".`, around(tLeak, m.index ?? 0))); break; }
    }

    // First person: AI speaking as a people or a tradition. Outside culture entries the narrator's
    // "we compare…" is house style, but "we" claiming research the report did not do is blocked (25 Dec).
    if (f.role !== 'title') {
      const plain = withoutQuotes(t).replace(GENERIC_WE, ' ');
      const m = f.role === 'culture' ? plain.match(/\b(?:[Ww]e|[Oo]urs?|[Uu]s)\b/) : plain.match(RESEARCH_WE);
      if (m) blockers.push(issue('first_person', f, `${f.role === 'culture' ? `Speaks as a member of ${f.culture ?? 'the group'}` : 'The report speaks as "we"'} ("${m[0]}") instead of attributing views to named sources.`, around(plain, m.index ?? 0)));
    }

    // "Confirmed" / "documented" with nothing behind it (26 Dec). A heading or pull quote may use the
    // word only if its own text does, with a citation; prose needs a citation in the same sentence.
    if (f.role === 'pullquote' || f.role === 'heading') {
      const m = uncitedCertainty(t);
      const backed = m && sentences(f.pairedBody ?? '').some((s) => new RegExp(`\\b${m}\\b`, 'i').test(s) && HAS_CITATION.test(s));
      if (m && !backed) blockers.push(issue('unsourced_certainty', f, `Says "${m}" but its own text does not, with a citation.`, clip(t, 160)));
    } else if (f.role !== 'title' && f.role !== 'question') {
      for (const s of sentences(t)) {
        const m = uncitedCertainty(s);
        if (m) { blockers.push(issue('unsourced_certainty', f, `Says "${m}" with no citation in the sentence.`, clip(s, 160))); break; }
      }
    }

    // Duplicate sentence inside one field
    const seen = new Set<string>();
    for (const s of sentences(t)) {
      const k = normalize(s);
      if (wordCount(k) < 8) continue;
      if (seen.has(k)) { blockers.push(issue('duplicate_text', f, 'The same sentence appears twice in this section.', s)); break; }
      seen.add(k);
    }

    // Citation numbers past the end of the source list
    const bad = [...new Set(citations(t).filter((n) => n < 1 || n > nSources))];
    if (bad.length) blockers.push(issue('bad_citation_number', f, `Cites ${bad.map((n) => `[${n}]`).join(' ')} but the report has ${nSources} source${nSources === 1 ? '' : 's'}.`));

    // "Could not be verified" with no logged second search (no search log exists yet)
    const uv = t.match(UNVERIFIED);
    if (uv) blockers.push(issue('unverified_without_search', f, `Says "${uv[0]}" but no second search is logged for this report.`, around(t, uv.index ?? 0)));

    // No source, no perspective; a finding needs at least one source
    if (f.role === 'culture' && citations(t).length === 0) {
      blockers.push(issue('missing_citation', f, `No source connects ${f.culture ?? 'this culture'} to the topic.`));
    }
    if (f.path.match(/^@added_sections\.\d+\.text$/) && citations(t).length === 0) {
      blockers.push(issue('missing_citation', f, 'This added section cites no source.'));
    }
    if (f.path.match(/^jaw_drop_layers\.\d+\.content$/) && citations(t).length === 0) {
      blockers.push(issue('missing_citation', f, 'This finding cites no source.'));
    }
  }

  // Duplicate sentences across sections: noted, not blocking (summaries legitimately repeat).
  const firstSeen = new Map<string, Field>();
  for (const f of fields) {
    if (!['body', 'culture'].includes(f.role)) continue;
    for (const s of sentences(f.text)) {
      const k = normalize(s);
      if (wordCount(k) < 12) continue;
      const prev = firstSeen.get(k);
      if (prev && prev.path !== f.path) notes.push(issue('duplicate_text', f, `Repeats a sentence from ${prev.where}.`, s));
      else firstSeen.set(k, f);
    }
  }

  // Intro
  const intro = fields.find((f) => f.role === 'intro');
  if (!intro) blockers.push({ check: 'missing_field', path: '@overview_summary', where: 'Intro (overview)', reason: 'The report has no intro.' });
  else if (wordCount(intro.text) < INTRO_MIN_WORDS) blockers.push(issue('intro_too_short', intro, `The intro is ${wordCount(intro.text)} words; a new reader needs at least ${INTRO_MIN_WORDS} to learn what, who, when and where.`, intro.text));

  // Required sections
  if (!o.title?.trim() && !r.title?.trim()) blockers.push({ check: 'missing_field', path: 'title', where: 'Title', reason: 'The report has no title.' });
  if (!o.executive_summary?.trim()) blockers.push({ check: 'missing_field', path: 'executive_summary', where: 'Research summary', reason: 'The research summary is empty.' });
  if (!(o.jaw_drop_layers ?? []).length) blockers.push({ check: 'missing_field', path: 'jaw_drop_layers', where: 'Findings', reason: 'The report has no findings.' });
  if (!nSources) blockers.push({ check: 'missing_field', path: 'sources', where: 'Sources', reason: 'The report lists no sources.' });
  // The short page shows only written summaries of each side (25 Dec); without them it has no debate.
  if (!r.overview_advocate_summary?.trim()) blockers.push({ check: 'missing_field', path: '@overview_advocate_summary', where: 'Debate teaser: case for', reason: 'The short page has no summary of the case for.' });
  if (!r.overview_skeptic_summary?.trim()) blockers.push({ check: 'missing_field', path: '@overview_skeptic_summary', where: 'Debate teaser: case against', reason: 'The short page has no summary of the case against.' });

  // Scores: the page renders none (24 Dec); the stored numbers stay hidden in the data.
  // A test fails if any score display returns to the page.

  // Counts a reader sees
  blockers.push(...countConflicts(r, fields));

  // Sources: links
  (o.sources ?? []).forEach((s, i) => {
    const where = `Source [${i + 1}]: ${clip(s.title ?? '(untitled)', 80)}`;
    if (!s.url) {
      if (ONLINE_TYPES.has(s.source_type)) blockers.push({ check: 'missing_link', path: `sources.${i}.url`, where, reason: `A ${s.source_type.replace('_', ' ')} source with no link, so a reader cannot open it.` });
      else notes.push({ check: 'missing_link', path: `sources.${i}.url`, where, reason: `No link (${s.source_type.replace('_', ' ')}); the checker cannot read it, so claims resting only on it cannot pass.` });
    } else if (!/^https?:\/\//i.test(s.url)) {
      blockers.push({ check: 'dead_link', path: `sources.${i}.url`, where, reason: `The link is not a web address: "${clip(s.url, 60)}".` });
    }
  });

  // Same source cited with different details; open questions about what the page no longer covers (25 Dec)
  blockers.push(...sourceDetailConflicts(o.sources ?? [], fields.map((f) => ({ where: f.where, path: f.path, text: f.text }))));
  const questions = fields.filter((f) => f.role === 'question' && /^open_questions\./.test(f.path)).map((f) => ({ where: f.where, path: f.path, text: f.text }));
  const body = fields.filter((f) => !/^open_questions\./.test(f.path)).map((f) => f.text).join(' ');
  blockers.push(...orphanQuestions(stored, r, body, questions));
  notes.push(...unmatchedNames(body, questions));

  // The same entry copied across peoples (26 Dec): 75%+ shared text blocks, 50-75% is a note to check.
  const cultures = fields.filter((f) => f.role === 'culture');
  for (let i = 0; i < cultures.length; i++) for (let j = i + 1; j < cultures.length; j++) {
    const share = sharedShare(cultures[i].text, cultures[j].text);
    if (share < 0.5) continue;
    const msg = `"${cultures[i].culture}" and "${cultures[j].culture}" share ${Math.round(share * 100)}% of their text.`;
    (share >= 0.75 ? blockers : notes).push(issue('copied_entry', cultures[j], share >= 0.75 ? `Copied entry: ${msg}` : `Possible copy: ${msg}`));
  }

  // Health
  if (o.health_sensitive && !hasHealthReview(r)) {
    blockers.push({ check: 'health_unreviewed', path: 'health_sensitive', where: 'Whole report', reason: 'Health-related report with no recorded review by a named person.' });
  }

  return { blockers, notes };
}

function dedupe(fields: Field[]): Field[] {
  const seen = new Set<string>();
  return fields.filter((f) => (seen.has(`${f.path}|${f.role}`) ? false : (seen.add(`${f.path}|${f.role}`), true)));
}

function around(t: string, at: number, n = 70): string {
  return t.slice(Math.max(0, at - n), at + n);
}

function hasHealthReview(r: ReportRow): boolean {
  const er = r.editorial_review as { health_review?: { reviewer?: string; reviewed_at?: string } } | null | undefined;
  return !!(er?.health_review?.reviewer && er.health_review.reviewed_at);
}

/** Every count of traditions or findings a reader sees must agree. */
export function countConflicts(r: ReportRow, fields: Field[] = readerFields(r)): GateIssue[] {
  const o = r.synthesized_output;
  const shown: Record<'traditions' | 'findings', { n: number; where: string }[]> = { traditions: [], findings: [] };
  // The header list of traditions is no longer shown (24 Dec), so it is not a count readers see.
  const perspectives = Object.keys(o.how_cultures_describe ?? {}).length;
  if (perspectives) shown.traditions.push({ n: perspectives, where: `"${perspectives} cultural perspectives" (overview)` });
  const layers = (o.jaw_drop_layers ?? []).length;
  if (layers) shown.findings.push({ n: layers, where: `"${layers} findings" (overview)` });

  const headline = fields.filter((f) => ['title', 'intro', 'summary'].includes(f.role) || f.path === 'executive_summary');
  for (const f of headline) {
    for (const m of f.text.matchAll(COUNT_IN_PROSE)) {
      const noun = m[2].toLowerCase() === 'findings' ? 'findings' : 'traditions';
      shown[noun].push({ n: Number(m[1]), where: `${f.where}: "${m[0].trim()}"` });
    }
  }
  const out: GateIssue[] = [];
  for (const noun of ['traditions', 'findings'] as const) {
    const distinct = [...new Set(shown[noun].map((s) => s.n))];
    if (distinct.length > 1) {
      out.push({
        check: 'count_mismatch', path: `@counts.${noun}`, where: 'Counts across the page',
        reason: `The page gives ${distinct.length} different numbers of ${noun === 'traditions' ? 'traditions/cultures' : 'findings'}: ${shown[noun].map((s) => `${s.n} in ${s.where}`).join('; ')}.`,
      });
    }
  }
  return out;
}

/**
 * Passages reused verbatim from other reports (12-word overlaps). Reuse alone
 * is a note; the independent checker decides whether it belongs here.
 */
export function reusedPassages(r: ReportRow, corpus: ReportRow[]): GateIssue[] {
  const shingles = (t: string) => {
    const w = normalize(t).split(' ');
    const s = new Set<string>();
    for (let i = 0; i + 12 <= w.length; i++) s.add(w.slice(i, i + 12).join(' '));
    return s;
  };
  const others = corpus.filter((x) => x.slug !== r.slug).map((x) => ({ x, sh: shingles(readerFields(x).filter((f) => ['body', 'culture'].includes(f.role)).map((f) => f.text).join(' ')) }));
  const out: GateIssue[] = [];
  for (const f of readerFields(r).filter((f) => ['body', 'culture'].includes(f.role))) {
    const mine = shingles(f.text);
    for (const { x, sh } of others) {
      let hits = 0;
      for (const s of mine) if (sh.has(s)) hits++;
      if (hits >= 3) { out.push({ check: 'reused_text', path: f.path, where: f.where, reason: `Shares a passage word for word with "${x.title}".` }); break; }
    }
  }
  return out;
}
