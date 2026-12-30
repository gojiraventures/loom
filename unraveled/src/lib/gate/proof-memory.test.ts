/**
 * R108 1: the gate remembers what it has proved. A cited part that both runs found supported, with its quotes
 * found by code, and a source both runs matched to its citation, are saved. They are reused until something
 * they depend on changes: the sentence or part, the source's link or citation, the text fetched, the proof
 * quotes, the checker model or the question's wording. Keys hold text, never claim numbers, so adding a field
 * keeps them. Only passes are saved; failures are asked again. Everything else is always asked. 60 days.
 */
import { describe, expect, it } from 'vitest';
import { runGate } from './gate';
import type { AskModel } from './checker';
import { gateCandidate } from './release';
import { claimProofKey, identityProofKey, memoryMap, PROOF_DAYS, reuseLine, type ProofMemory } from './proof-memory';
import type { SourceText } from './source-text';
import type { ReportRow } from './types';

const FACT = 'A German officer recorded the Masai story of a great flood.';
const FILLER = 'The tables list the counties, their roads and their rainfall. ';
const BOOK = `FOLK-LORE IN THE OLD TESTAMENT BY SIR JAMES GEORGE FRAZER, LONDON 1918. ${FILLER.repeat(30)}${FACT} ${FILLER.repeat(10)}`;
const URL = 'https://example.org/frazer';
const page = (text = BOOK) => async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', text, title: 'Folk-lore in the Old Testament', via: 'direct' });
const SENTENCE = 'A German officer recorded the Masai flood story.[1]';

function report(body: string, intro: string | null = null): ReportRow {
  return {
    id: '1', topic: 't', slug: 't', title: 'T', published: true,
    synthesized_output: {
      title: 'T', subtitle: 'S.', executive_summary: body, convergence_score: 0, key_findings: [] as never,
      traditions_analyzed: [], advocate_case: '', skeptic_case: '', jaw_drop_layers: [],
      shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {},
      sources: [{ title: 'Folk-Lore in the Old Testament', author: 'James George Frazer', year: 1918, source_type: 'book', url: URL, credibility_tier: 1 }] as never,
    },
    quick_brief: null, driving_question: null, overview_summary: intro, overview_advocate_summary: null, overview_skeptic_summary: null,
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  };
}

/** The checker: support answers `verdict` (quoting the fact when supported), identity `identity`. Counts each kind of question. */
function checker(verdict: 'supported' | 'not_supported', identity = 'match') {
  const asked: Record<string, number> = {};
  const claimsAsked: string[] = [];
  const ask = (async (system: string, user: string) => {
    const kind = system.includes('one cited source') ? 'support' : system.includes('FOUND BY CODE') ? 'identity'
      : system.includes('heading, a pull quote') ? 'pairs' : system.includes('dates and numbers') ? 'numbers' : system.includes('short versions') ? 'versions'
      : system.includes('report has a topic') ? 'relevance' : system.includes('new reader sees') ? 'intro' : 'uncited';
    asked[kind] = (asked[kind] ?? 0) + 1;
    const ids = (re: RegExp) => [...user.matchAll(re)].map((m) => m[1]);
    if (kind === 'support') {
      for (const m of user.matchAll(/--- claim \d+: (.*)/g)) claimsAsked.push(m[1]);
      return JSON.stringify({ identity, identity_reason: identity, claims: ids(/--- claim (\d+):/g).map((id) => (verdict === 'supported' ? { id, verdict, quotes: [FACT] } : { id, verdict, reason: 'not stated' })) });
    }
    if (kind === 'identity') return JSON.stringify({ identity, identity_reason: identity });
    if (kind === 'pairs') return JSON.stringify({ items: ids(/=== item (\S+) \(/g).map((id) => ({ id, verdict: 'matches' })) });
    if (kind === 'versions') return JSON.stringify({ status: 'checked', conflicts: [] });
    if (kind === 'numbers') return JSON.stringify({ status: 'checked', issues: [] });
    if (kind === 'relevance') return JSON.stringify({ items: ids(/=== (\S+) \(/g).map((id) => ({ id, verdict: 'on_topic' })) });
    if (kind === 'intro') return JSON.stringify({ who: [], when: [], where: [], where_needed: false, what: { ok: true, quote: '' }, why: { ok: true, quote: '' } });
    return JSON.stringify({ items: ids(/=== (u\d+)/g).map((id) => ({ id, kind: 'fine' })) });
  }) as AskModel;
  return { ask, asked, claimsAsked };
}
const SOURCE_CHECKS = ['wrong_source', 'check_could_not_run', 'not_found', 'unsupported_claim', 'contradicted_by_source'];
const sourceBlockers = (r: Awaited<ReturnType<typeof runGate>>) => r.blockers.filter((b) => SOURCE_CHECKS.includes(b.check));
const save = (m: ProofMemory, keys: { claims: string[]; identities: string[] }, at = new Date().toISOString()) => {
  for (const k of [...keys.claims, ...keys.identities]) m.put(k, { run: 'run-1', at });
};
/** One run that proves the sentence, saved as if both runs agreed. */
async function proved(body = SENTENCE, intro: string | null = null, at?: string) {
  const m = memoryMap();
  const r = await runGate(report(body, intro), { ask: checker('supported').ask, fetchSource: page(), proofMemory: m });
  save(m, r.proofs!, at);
  return m;
}

describe('what a run proves (R108 1)', () => {
  it('a supported part with its quote found, and a matched source, are listed as proved', async () => {
    const r = await runGate(report(SENTENCE), { ask: checker('supported').ask, fetchSource: page(), proofMemory: memoryMap() });
    expect(r.proofs?.claims).toHaveLength(1);
    expect(r.proofs?.identities).toHaveLength(1);
  });
  it('a failure is never listed', async () => {
    const r = await runGate(report(SENTENCE), { ask: checker('not_supported').ask, fetchSource: page(), proofMemory: memoryMap() });
    expect(r.proofs?.claims).toEqual([]);
  });
  it('a source the checker was unsure of proves nothing', async () => {
    const r = await runGate(report(SENTENCE), { ask: checker('supported', 'unsure').ask, fetchSource: page(), proofMemory: memoryMap() });
    expect(r.proofs?.claims).toEqual([]);
    expect(r.proofs?.identities).toEqual([]);
  });
});

describe('a remembered proof is reused (R108 1)', () => {
  it('the sentence is not asked again, and passes even if the checker would now say no', async () => {
    const m = await proved();
    const c = checker('not_supported');
    const r = await runGate(report(SENTENCE), { ask: c.ask, fetchSource: page(), proofMemory: m });
    expect(c.asked.support ?? 0).toBe(0);
    expect(sourceBlockers(r)).toEqual([]);
    expect(r.reused).toEqual({ claims: 1, identities: 1, runs: ['run-1'] });
  });
  it('keyed by text, not claim number: an intro added in front keeps the proof', async () => {
    const m = await proved();
    const c = checker('supported');
    await runGate(report(SENTENCE, 'Frazer gathered flood stories from many peoples.[1]'), { ask: c.ask, fetchSource: page(), proofMemory: m });
    expect(c.claimsAsked).toEqual(['Frazer gathered flood stories from many peoples.']);
  });
  it('the key names no claim number', () => {
    const k = (n: string) => claimProofKey({ sentence: `A German officer recorded the Masai flood story.[${n}]`, part: null, source: { url: URL, title: 'Folk-Lore in the Old Testament' }, text: BOOK, proofQuotes: [], model: 'm' });
    expect(k('1')).toBe(k('7'));
  });
  it('the checks that are always fresh still run: headings, short versions, numbers, relevance, intro, uncited', async () => {
    const m = await proved();
    const c = checker('supported');
    await runGate(report(`${SENTENCE} The stories differ a great deal from one people to the next.`, 'Frazer gathered flood stories.'), { ask: c.ask, fetchSource: page(), proofMemory: m });
    for (const kind of ['versions', 'numbers', 'intro', 'uncited']) expect(c.asked[kind], kind).toBeGreaterThan(0);
  });
});

describe('a proof is dropped when what it depends on changes (R108 1)', () => {
  const askedAgain = async (m: ProofMemory, body = SENTENCE, text = BOOK) => {
    const c = checker('supported');
    await runGate(report(body), { ask: c.ask, fetchSource: page(text), proofMemory: m });
    return (c.asked.support ?? 0) > 0;
  };
  it('the sentence changes', async () => expect(await askedAgain(await proved(), 'A German officer wrote down the Masai flood story.[1]')).toBe(true));
  it('the fetched text changes', async () => expect(await askedAgain(await proved(), SENTENCE, `${BOOK} A new paragraph.`)).toBe(true));
  it('nothing changes: not asked', async () => expect(await askedAgain(await proved())).toBe(false));
  it('the citation, link, proof quotes, model or question wording change the key', () => {
    const base = { sentence: SENTENCE, part: null, source: { url: URL, title: 'Folk-Lore in the Old Testament', author: 'Frazer', year: 1918 }, text: BOOK, proofQuotes: [] as string[], model: 'm' };
    const k = claimProofKey(base);
    expect(claimProofKey({ ...base, source: { ...base.source, url: `${URL}/2` } })).not.toBe(k);
    expect(claimProofKey({ ...base, source: { ...base.source, year: 1919 } })).not.toBe(k);
    expect(claimProofKey({ ...base, proofQuotes: [FACT] })).not.toBe(k);
    expect(claimProofKey({ ...base, model: 'm2' })).not.toBe(k);
    expect(claimProofKey({ ...base, question: 'other wording' })).not.toBe(k);
    expect(claimProofKey({ ...base, part: 'a part' })).not.toBe(k);
    expect(identityProofKey({ source: base.source, text: BOOK, model: 'm' })).not.toBe(identityProofKey({ source: base.source, text: `${BOOK}.`, model: 'm' }));
  });
  it(`expires after ${PROOF_DAYS} days`, async () => {
    const old = new Date(Date.now() - (PROOF_DAYS + 1) * 864e5).toISOString();
    expect(await askedAgain(await proved(SENTENCE, null, old))).toBe(true);
  });
});

describe('a remembered source match stands (R108 1)', () => {
  it('a new sentence on a matched source is asked, and an "unsure" identity answer then makes no sign-off', async () => {
    const m = await proved();
    const c = checker('supported', 'unsure');
    const r = await runGate(report(`${SENTENCE} Frazer tells the Masai story of a great flood.[1]`), { ask: c.ask, fetchSource: page(), proofMemory: m });
    expect(c.claimsAsked).toEqual(['Frazer tells the Masai story of a great flood.']);
    expect(c.asked.identity ?? 0).toBe(0);
    expect(sourceBlockers(r)).toEqual([]);
  });
});

describe('saving needs both runs (R108 1)', () => {
  const version = (text: string) => ({ report: report(text), plan: { hides: [], edits: [], hide_entities: [], hide_audio: true }, cards: [] });
  it('both runs supported: saved, and the next run reuses it and says so', async () => {
    const m = memoryMap();
    const ask = checker('supported').ask;
    await gateCandidate({ ...version(SENTENCE), isNewReport: true }, null, { ask, askFresh: ask, removed: [], fetchSource: page(), proofMemory: m, runId: 'run-A' });
    expect(m.size()).toBe(2);
    const res = await gateCandidate({ ...version(SENTENCE), isNewReport: true }, null, { ask, askFresh: ask, removed: [], fetchSource: page(), proofMemory: m, runId: 'run-B' });
    expect(res.reused).toEqual({ claims: 1, identities: 1, runs: ['run-A'] });
  });
  it('one run supported and the other not: nothing saved', async () => {
    const m = memoryMap();
    let n = 0;
    const yes = checker('supported').ask, no = checker('not_supported').ask;
    const ask = (async (system: string, user: string) => (system.includes('one cited source') ? (n++ === 0 ? yes : no)(system, user) : yes(system, user))) as AskModel;
    await gateCandidate({ ...version(SENTENCE), isNewReport: true }, null, { ask, askFresh: ask, removed: [], fetchSource: page(), proofMemory: m, runId: 'run-A' });
    expect(m.size()).toBe(1); // the source match only: both runs matched it
    expect(m.get(claimProofKey({ sentence: SENTENCE, part: null, source: { url: URL, title: 'Folk-Lore in the Old Testament', author: 'James George Frazer', year: 1918 }, text: BOOK, proofQuotes: [], model: process.env.GATE_CHECKER_MODEL ?? 'gpt-6.1-terra' }))).toBeUndefined();
  });
});

describe('the release screen says what was reused (R108 1)', () => {
  it('counts and runs', () => {
    expect(reuseLine({ claims: 140, identities: 30, runs: ['great-flood 2026-12-30T05:00'] })).toBe('reused 140 sentence proofs and 30 source matches from run great-flood 2026-12-30T05:00 (each kept up to 60 days)');
    expect(reuseLine(undefined)).toBe('nothing reused from earlier runs');
  });
});
