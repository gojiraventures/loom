/**
 * R94 3a (proposal): "unsure" whether a page is the cited work is not "wrong". Only "mismatch" cancels a
 * source. An "unsure" source is asked about once more, now shown where the page names the author, the year
 * and the title (found by code); if still unsure it becomes one sign-off for the source, and the verdicts on
 * the sentences that cite it stand. Found on the Great Flood run (report 126): twelve sentences the checker
 * said a book supported failed because the book's title page was not in its first 1,500 characters.
 */
import { describe, expect, it } from 'vitest';
import { runGate } from './gate';
import type { AskModel } from './checker';
import { gateCandidate, splitUnread, IDENTITY_KEY } from './release';
import { identityEvidence } from './passages';
import type { SourceText } from './source-text';
import type { ReportRow } from './types';

const FILLER = 'The tables list the counties, their roads and their rainfall. ';
const TITLE_PAGE = 'FOLK-LORE IN THE OLD TESTAMENT BY SIR JAMES GEORGE FRAZER MACMILLAN AND CO., LONDON 1918';
const FACT = 'A German officer recorded the Masai story of a great flood.';
// The book's own title page sits after a long library header, past the first 1,500 characters.
const BOOK = `Digitized by the library. ${FILLER.repeat(60)}${TITLE_PAGE}. ${FILLER.repeat(40)}${FACT} ${FILLER.repeat(20)}`;
const URL = 'https://example.org/frazer';
const fetchSource = async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', text: BOOK, title: 'Full text of Folk-lore in the Old Testament', via: 'direct' });

function report(text: string): ReportRow {
  return {
    id: '1', topic: 't', slug: 't', title: 'T', published: true,
    synthesized_output: {
      title: 'T', subtitle: 'S.', executive_summary: text, convergence_score: 0, key_findings: [] as never,
      traditions_analyzed: [], advocate_case: '', skeptic_case: '', jaw_drop_layers: [],
      shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {},
      sources: [{ title: 'Folk-Lore in the Old Testament, vol. 1', author: 'James George Frazer', year: 1918, source_type: 'book', url: URL, credibility_tier: 1 }] as never,
    },
    quick_brief: null, driving_question: null, overview_summary: null, overview_advocate_summary: null, overview_skeptic_summary: null,
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  };
}

const claimIds = (u: string) => [...u.matchAll(/--- claim (\d+):/g)].map((m) => m[1]);
/** The support question answers `first` for identity and "supported" (with the fact quoted); the second identity question answers `second`. */
function checker(first: string, second: string): AskModel & { identityPrompts: string[] } {
  const identityPrompts: string[] = [];
  const ask = (async (system: string, user: string) => {
    const ids = (re: RegExp) => [...user.matchAll(re)].map((m) => m[1]);
    if (system.includes('one cited source')) return JSON.stringify({ identity: first, identity_reason: 'the opening is a library header', claims: claimIds(user).map((id) => ({ id, verdict: 'supported', quotes: [FACT] })) });
    if (system.includes('FOUND BY CODE')) { identityPrompts.push(`${system}\n---\n${user}`); return JSON.stringify({ identity: second, identity_reason: `second answer: ${second}` }); }
    if (system.includes('heading, a pull quote')) return JSON.stringify({ items: ids(/=== item (\S+) \(/g).map((id) => ({ id, verdict: 'matches' })) });
    if (system.includes('short versions')) return JSON.stringify({ status: 'checked', conflicts: [] });
    if (system.includes('dates and numbers')) return JSON.stringify({ status: 'checked', issues: [] });
    if (system.includes('report has a topic')) return JSON.stringify({ items: ids(/=== (\S+) \(/g).map((id) => ({ id, verdict: 'on_topic' })) });
    if (system.includes('new reader sees')) return JSON.stringify({ who: [], when: [], where: [], where_needed: false, what: { ok: true, quote: '' }, why: { ok: true, quote: '' } });
    return JSON.stringify({ items: ids(/=== (u\d+)/g).map((id) => ({ id, kind: 'fine' })) });
  }) as AskModel & { identityPrompts: string[] };
  ask.identityPrompts = identityPrompts;
  return ask;
}
const TWO = 'A German officer recorded the Masai flood story.[1] Frazer tells the Masai story of a great flood.[1]';
const gate = (ask: AskModel, text = TWO) => runGate(report(text), { ask, fetchSource });
/** Only the source checks; the page-wide code checks (intro, teasers) are not what these tests are about. */
const SOURCE_CHECKS = ['wrong_source', 'check_could_not_run', 'not_found', 'unsupported_claim', 'contradicted_by_source', 'citation_mismatch', 'citation_not_found'];
const sourceBlockers = (r: Awaited<ReturnType<typeof gate>>) => r.blockers.filter((b) => SOURCE_CHECKS.includes(b.check));
const checks = (r: Awaited<ReturnType<typeof gate>>) => sourceBlockers(r).map((b) => b.check);

describe('a source the checker could not place (R94 3a)', () => {
  it('"unsure", then "match" when shown the title page: nothing blocks, the sentences pass', async () => {
    const r = await gate(checker('unsure', 'match'));
    expect(sourceBlockers(r)).toEqual([]);
    expect(r.supported?.length).toBe(2);
  });

  it('still "unsure": one sign-off for the source, and the sentence verdicts stand', async () => {
    const r = await gate(checker('unsure', 'unsure'));
    expect(checks(r)).toEqual(['check_could_not_run']);
    expect(sourceBlockers(r)[0].path).toBe('sources.0.url');
    expect(sourceBlockers(r)[0].reason).toMatch(/^source \[1\] could not be confirmed as the cited work: second answer: unsure/);
    expect(r.supported?.length).toBe(2);
    const split = splitUnread(sourceBlockers(r), report(TWO).synthesized_output.sources);
    expect(split.issues).toEqual([]);
    expect(split.unread).toHaveLength(1);
    expect(split.unread[0].key.startsWith(IDENTITY_KEY)).toBe(true);
    expect(split.unread[0].claim).toMatch(/Is the link for source \[1\] the cited work\?/);
  });

  it('"mismatch" on the second question cancels the source, as a first "mismatch" always did', async () => {
    const r = await gate(checker('unsure', 'mismatch'));
    expect(checks(r)).toContain('wrong_source');
    expect(checks(r)).not.toContain('not_found');
    expect(r.supported ?? []).toEqual([]);
  });

  it('"mismatch" on the first question: no second question, the source is cancelled', async () => {
    const ask = checker('mismatch', 'match');
    const r = await gate(ask);
    expect(ask.identityPrompts).toEqual([]);
    expect(checks(r)).toContain('wrong_source');
    expect(r.supported ?? []).toEqual([]);
  });

  it('"match" on the first question: no second question', async () => {
    const ask = checker('match', 'mismatch');
    expect(sourceBlockers(await gate(ask))).toEqual([]);
    expect(ask.identityPrompts).toEqual([]);
  });

  it('the second question is shown the title page found by code, not only the opening, and is asked once per source', async () => {
    const ask = checker('unsure', 'match');
    await gate(ask);
    expect(ask.identityPrompts).toHaveLength(1);
    expect(BOOK.indexOf(TITLE_PAGE)).toBeGreaterThan(1500);
    expect(ask.identityPrompts[0]).toContain('SIR JAMES GEORGE FRAZER MACMILLAN AND CO., LONDON 1918');
  });
});

describe('the second identity question (R96 2)', () => {
  it('labels the opening and the passages found by code, and says a mention is not the work', async () => {
    const ask = checker('unsure', 'match');
    await gate(ask);
    const [system, user] = ask.identityPrompts[0].split('\n---\n');
    expect(system).toContain('A page that only cites, lists or reviews the work is not the work. If the passages show only that, answer mismatch or unsure.');
    expect(user).toContain('OPENING OF THE PAGE AT THE LINK:');
    expect(user).toContain('FOUND BY CODE');
    expect(user.indexOf('FOUND BY CODE')).toBeLessThan(user.indexOf(TITLE_PAGE.slice(0, 30)));
    expect(user.indexOf('OPENING OF THE PAGE')).toBeLessThan(user.indexOf('FOUND BY CODE'));
  });
});

describe('identityEvidence', () => {
  it('three authors and a year: the title is still shown (R96 3)', () => {
    const far = (s: string) => `${FILLER.repeat(30)}${s} `;
    const text = `${FILLER.repeat(30)}${far('Printed in 2005.')}${far('Atwater measured the deposits.')}${far('Satake modelled the wave.')}${far('Tsuji read the records.')}${far('THE ORPHAN TSUNAMI OF 1700, second edition.')}`;
    const got = identityEvidence(text, { title: 'The Orphan Tsunami of 1700', author: 'Brian Atwater, Kenji Satake, Yoshinobu Tsuji', year: 2005 });
    expect(got.slice(1).join(' ')).toContain('THE ORPHAN TSUNAMI OF 1700');
  });

  it('finds the author near the year, the year and the title, past the opening', () => {
    const got = identityEvidence(BOOK, { title: 'Folk-Lore in the Old Testament, vol. 1', author: 'James George Frazer', year: 1918 });
    expect(got[0]).toBe(BOOK.slice(0, 1500));
    expect(got.slice(1).join(' ')).toContain(TITLE_PAGE);
  });
  it('with no author field, takes the name from a title cited as "Name, Title"', () => {
    const got = identityEvidence(BOOK, { title: 'Frazer, Folk-Lore in the Old Testament, vol. 1, 1918', author: null, year: 1918 });
    expect(got.slice(1).join(' ')).toContain('JAMES GEORGE FRAZER');
  });
  it('a page that never names the work gives the opening only', () => {
    expect(identityEvidence(FILLER.repeat(100), { title: 'Folk-Lore in the Old Testament', author: 'James George Frazer', year: 1918 })).toHaveLength(1);
  });
});

describe('the identity sign-off and the live page (R96 1)', () => {
  // The identity sign-off's key holds the source, not a claim's words: a doubt the live page already had
  // must not hide it when the change adds a sentence citing that source.
  const version = (text: string) => ({ report: report(text), plan: { hides: [], edits: [], hide_entities: [], hide_audio: true }, cards: [] });
  it('live page unsure on [1], the new version adds a sentence citing [1]: one sign-off', async () => {
    const ask = checker('unsure', 'unsure');
    const live = version('A German officer recorded the Masai flood story.[1]');
    const cand = { ...version('A German officer recorded the Masai flood story.[1] Frazer tells the Masai story of a great flood.[1]'), isNewReport: false };
    const res = await gateCandidate(cand, live, { ask, askFresh: ask, removed: [], fetchSource });
    expect(res.softFails.filter((u) => u.key.startsWith(IDENTITY_KEY))).toHaveLength(1);
  });
  it('a change that cites no such source gets no identity sign-off', async () => {
    const ask = checker('unsure', 'unsure');
    const live = version('A German officer recorded the Masai flood story.[1]');
    const cand = { ...version('A German officer recorded the Masai flood story.[1] The stories differ a great deal.'), isNewReport: false };
    const res = await gateCandidate(cand, live, { ask, askFresh: ask, removed: [], fetchSource });
    expect(res.softFails.filter((u) => u.key.startsWith(IDENTITY_KEY))).toHaveLength(0);
  });
});
