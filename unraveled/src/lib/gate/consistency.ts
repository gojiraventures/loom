/**
 * Consistency checks added 25 Dec (Mike):
 *  - the same source cited with different details (year or journal) in the source
 *    list, the prose, or the People & Institutions cards;
 *  - open questions about something the page no longer shows.
 */
import type { GateIssue, ReportRow } from './types';

type Source = ReportRow['synthesized_output']['sources'][number];
/** `subject`: the person a card is about, so "Co-authored the 2016 ... study" counts as their citation. */
export interface Place { where: string; path?: string; text: string; subject?: string }

const ORG_WORDS = /^(And|With|The|Translator|Editor|Editors|Eds|Department|University|Press|Agency|Central|Intelligence|Senate|National|Foundation|Association|Museum|Library|Society|Institute|Committee|Office|Government|Council|Version|James|King)$/;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const YEAR = '((?:1[5-9]|20)\\d\\d)';

/** Family names of a source's authors, in order ("Patrick D. Nunn and Nicholas J. Reid" -> Nunn, Reid). */
export function surnames(author: string | null | undefined): string[] {
  if (!author) return [];
  const parts = author.replace(/\(.*?\)/g, '').split(/\s*(?:;|\band\b|&|\bwith\b)\s*/)
    // "Jumper, E.J., Adler, A.D." -> one part per "Last, Initials"
    .flatMap((p) => p.split(/,\s*(?=[A-Z][a-z'’-]+,\s*[A-Z]\.)/))
    .map((p) => p.replace(/,?\s*et al\.?/i, '').trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const comma = p.match(/^([A-Z][A-Za-z'’-]+),/); // "Reid, Nicholas", "Morishima, Kunihiro"
    const words = p.match(/[A-Z][a-z'’-]{2,}/g) ?? [];
    const name = comma ? comma[1] : words[words.length - 1];
    if (name && !ORG_WORDS.test(name)) out.push(name);
  }
  return out;
}

/** The journal or container a source names, if any. */
const journalOf = (s: Source) => `${s.page_or_section ?? ''} ${s.title ?? ''}`;
const JOURNAL_IN_TEXT = /(Journal of (?:the )?[A-Z][A-Za-z]+(?: (?:of |the )?[A-Z][A-Za-z]+)*|[A-Z][a-z]+(?: (?:of |the )?[A-Z][a-z]+)* Journal|[A-Z][a-z]+ Geographer|Scientific Reports|Applied Optics|Nature|Science|Antiquity|PNAS)\b/;

/** Mentions of a listed work that give a different year or journal. */
export function sourceDetailConflicts(sources: Source[], places: Place[]): GateIssue[] {
  const out: GateIssue[] = [];
  // 1. The same work listed twice with a different year or different authors.
  const byTitle = new Map<string, { s: Source; n: number }[]>();
  sources.forEach((s, i) => {
    const k = (s.title ?? '').toLowerCase().replace(/[^a-z0-9 ]/g, '').split(/\s+/).slice(0, 8).join(' ');
    if (k.length > 15) byTitle.set(k, [...(byTitle.get(k) ?? []), { s, n: i + 1 }]);
  });
  for (const list of byTitle.values()) {
    if (list.length < 2) continue;
    const years = new Set(list.map((x) => x.s.year));
    const leads = new Set(list.map((x) => surnames(x.s.author)[0]));
    if (years.size > 1 || leads.size > 1) {
      out.push({ check: 'source_mismatch', path: `sources.${list[0].n - 1}`, where: `Sources ${list.map((x) => `[${x.n}]`).join(' and ')}`,
        reason: `The same work is listed more than once with different details: ${list.map((x) => `[${x.n}] ${x.s.author ?? '?'}, ${x.s.year ?? '?'}`).join('; ')}.` });
    }
  }
  // 2. Prose or a card cites a listed work with another year or journal.
  sources.forEach((s, i) => {
    const names = surnames(s.author);
    if (!names.length || !s.year) return;
    const [lead, second] = names;
    const sameAuthors = sources.filter((x) => surnames(x.author)[0] === lead);
    const titleKey = (s.title ?? '').split(':')[0].replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3).slice(0, 3);
    for (const pl of places) {
      for (const sent of pl.text.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
        const bySubject = !!pl.subject && new RegExp(`\\b${esc(lead)}\\b`).test(pl.subject);
        if (!bySubject && !new RegExp(`\\b${esc(lead)}\\b`).test(sent)) continue;
        if (!bySubject && second && !new RegExp(`\\b${esc(second)}\\b`).test(sent) && !/et al/.test(sent)) continue;
        // A year tied to the name in citation form. Tight: "Nunn and Reid (2016)", "(Nunn & Reid, Australian Geographer, 2016)",
        // "a 2016 study by Patrick Nunn", and on a card about the author, "the 2016 ... study". Loose ("Metzger's 'Title' (1987)",
        // "Heyerdahl's Ra II expedition (1970)") counts only when the sentence also names the work's title or journal.
        const L = `\\b${esc(lead)}(?:\\s+(?:and|&)\\s+[A-Z][\\w'’-]+|\\s+et al\\.?)?`;
        const tight = [
          new RegExp(`${L},?\\s*\\(\\s*(?:[^()]{0,60},\\s*)?${YEAR}\\s*\\)`),
          new RegExp(`\\(\\s*${esc(lead)}\\b[^()]{0,80}?,\\s*${YEAR}\\s*[;)]`),
          new RegExp(`\\b${YEAR}\\s+(?:[A-Z][\\w ]{0,40}\\s+)?(?:study|paper|article|book|report)\\s+by\\s+(?:[A-Z][\\w.]*\\s+){0,2}${esc(lead)}\\b`),
          ...(bySubject ? [new RegExp(`\\bthe\\s+${YEAR}\\s+(?:[A-Z][\\w ]{0,40}\\s+)?(?:study|paper|article|book|report)\\b`)] : []),
        ];
        const loose = [
          new RegExp(`\\b${esc(lead)}\\b[^.()]{0,60}?\\(\\s*(?:[^()]{0,60},\\s*)?${YEAR}\\s*\\)`),
          new RegExp(`\\b${YEAR}\\s+(?:paper|study|article|book)\\b[^.]{0,80}?\\b${esc(lead)}\\b`),
        ];
        const tm = tight.map((re) => sent.match(re)).find(Boolean);
        const m = tm ?? loose.map((re) => sent.match(re)).find(Boolean);
        if (!m) continue;
        const year = Number(m.slice(1).find(Boolean));
        const jm = sent.match(JOURNAL_IN_TEXT);
        const journal = jm?.[1];
        const namesTitle = titleKey.length >= 2 && titleKey.every((w) => sent.includes(w));
        const namesJournal = !!journal && journalOf(s).includes(journal);
        const onlyWork = !!tm && sameAuthors.length === 1 && Math.abs(year - s.year) <= 2;
        if (!(namesTitle || namesJournal || onlyWork)) continue;
        // Another listed work by the same author with that year is a different citation, not a conflict.
        if (sameAuthors.some((x) => x.year === year && x !== s && !(namesTitle || namesJournal))) continue;
        const badYear = year !== s.year;
        const badJournal = !!journal && s.source_type === 'journal' && !journalOf(s).includes(journal);
        if (!badYear && !badJournal) continue;
        out.push({ check: 'source_mismatch', path: pl.path ?? `sources.${i}`, where: pl.where,
          reason: `Cites ${s.author} differently from source [${i + 1}] (${s.year}${journalOf(s).trim() ? `, ${journalOf(s).trim().slice(0, 60)}` : ''}): ${[badYear ? `year ${year}` : '', badJournal ? `journal "${journal}"` : ''].filter(Boolean).join(', ')}.`,
          excerpt: sent.slice(0, 200) });
      }
    }
  });
  return out;
}

/**
 * Open questions about something the page no longer shows: a culture whose entry
 * is hidden (or renamed) and named nowhere else on the page, or an indigenous or
 * oral-tradition question when the page shows no culture entries.
 */
export function orphanQuestions(stored: ReportRow, shown: ReportRow, bodyText: string, questions: Place[]): GateIssue[] {
  const out: GateIssue[] = [];
  const body = bodyText.toLowerCase();
  const shownCultures = Object.keys(shown.synthesized_output.how_cultures_describe ?? {});
  const gone = Object.keys(stored.synthesized_output.how_cultures_describe ?? {})
    .filter((c) => !shownCultures.includes(c))
    .flatMap((c) => [c, ...c.split(/[()/]/)].map((x) => x.trim()).filter((x) => x.length > 3));
  for (const q of questions) {
    const named = [...new Set(gone.filter((c) => new RegExp(`\\b${esc(c)}\\b`, 'i').test(q.text) && !body.includes(c.toLowerCase())))];
    if (named.length) out.push({ check: 'orphan_question', path: q.path ?? '', where: q.where, reason: `Asks about ${named.join(', ')}, which the page no longer covers.`, excerpt: q.text.slice(0, 200) });
    else if (/\bindigenous\b|\boral traditions?\b/i.test(q.text) && !shownCultures.length && !/\bindigenous\b/.test(body)) {
      out.push({ check: 'orphan_question', path: q.path ?? '', where: q.where, reason: 'Asks about indigenous or oral-tradition knowledge, but the page shows no culture entries and does not discuss it.', excerpt: q.text.slice(0, 200) });
    }
  }
  return out;
}

/** Proper names in an open question that appear nowhere else on the page (a note for review, not a blocker). */
export function unmatchedNames(bodyText: string, questions: Place[]): GateIssue[] {
  const body = bodyText.toLowerCase();
  const out: GateIssue[] = [];
  for (const q of questions) {
    const names = [...q.text.matchAll(/(?<=[a-z,;:] )([A-Z][a-zA-Z'’-]{3,}(?: [A-Z][a-zA-Z'’-]+)*)/g)]
      .map((m) => m[1].replace(/['’]s$/, ''))
      .filter((n) => !body.includes(n.toLowerCase()));
    if (names.length) out.push({ check: 'orphan_question', path: q.path ?? '', where: q.where, reason: `Names ${[...new Set(names)].join(', ')}, which appear nowhere else on the page.` });
  }
  return out;
}
