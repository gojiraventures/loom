/**
 * Proof quotes (R86 2, proposal): a plan may give, for a cited sentence, the exact words in the source
 * that support it. Code checks the words are really there; the checker is shown them in context and
 * still judges the sentence. Also: long sources are kept whole, an article's own header is kept, a
 * sentence citing several sources is judged against them together, and "not covered" without a proof
 * quote is reported as "not found". Nothing here lets a claim through that the checker does not support.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGate } from './gate';
import type { AskModel } from './checker';
import { fetchSourceText, htmlToText, type SourceText } from './source-text';
import { parsePlan } from './reader-plan';
import { JOINT_NOTE } from './checker';
import { FALSE_OR_CONTRADICTORY } from './release';
import { findQuote } from './passages';
import type { ReportRow } from './types';

const FILLER = 'The annual report lists the counties, their roads and their rainfall in tables. ';
const FACT = 'Yu separated the nine streams and led them all to the sea.';
// The fact sits far into a long book, past where the excerpt picker would look for the sentence's words.
const BOOK = FILLER.repeat(400) + 'Of Yu and the nine streams much is said elsewhere in passing. ' + FILLER.repeat(400) + FACT + ' ' + FILLER.repeat(50);

function report(sentence: string, sources: { title: string; url: string }[]): ReportRow {
  return {
    id: '1', topic: 't', slug: 't', title: 'T', published: true,
    synthesized_output: {
      title: 'T', subtitle: 'S.', executive_summary: sentence, convergence_score: 0, key_findings: [] as never,
      traditions_analyzed: [], advocate_case: '', skeptic_case: '', jaw_drop_layers: [],
      shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {},
      sources: sources.map((s) => ({ title: s.title, author: null, year: 1900, source_type: 'book', url: s.url, credibility_tier: 1 })) as never,
    },
    quick_brief: null, driving_question: null, overview_summary: null, overview_advocate_summary: null, overview_skeptic_summary: null,
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  };
}

const pages: Record<string, string> = {
  'https://example.org/mencius': `The Works of Mencius. ${BOOK}`,
  'https://example.org/a': 'Source A. Meltwater Pulse 1A raised global sea level by about 18 meters in 500 years.',
  'https://example.org/b': 'Source B. The Storegga slide set off a tsunami around 6200 BCE that reached far inland.',
};
const fetchSource = async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', text: pages[url], title: url, via: 'direct' });

type Support = (user: string) => { identity: string; claims: { id: string; verdict: string; quotes?: string[]; reason?: string }[] };
/** Support questions go to `support`; every other check answers "fine". */
function checker(support: Support): AskModel & { prompts: string[] } {
  const prompts: string[] = [];
  const ask = (async (system: string, user: string) => {
    prompts.push(user);
    const ids = (re: RegExp) => [...user.matchAll(re)].map((m) => m[1]);
    if (system.includes('one cited source')) return JSON.stringify(support(user));
    if (system.includes('heading, a pull quote')) return JSON.stringify({ items: ids(/=== item (\S+) \(/g).map((id) => ({ id, verdict: 'matches' })) });
    if (system.includes('short versions')) return JSON.stringify({ status: 'checked', conflicts: [] });
    if (system.includes('dates and numbers')) return JSON.stringify({ status: 'checked', issues: [] });
    if (system.includes('report has a topic')) return JSON.stringify({ items: ids(/=== (\S+) \(/g).map((id) => ({ id, verdict: 'on_topic' })) });
    if (system.includes('new reader sees')) return JSON.stringify({ who: [], when: [], where: [], where_needed: false, what: { ok: true, quote: '' }, why: { ok: true, quote: '' } });
    return JSON.stringify({ items: ids(/=== (u\d+)/g).map((id) => ({ id, kind: 'fine' })) });
  }) as AskModel & { prompts: string[] };
  ask.prompts = prompts;
  return ask;
}
const claimIds = (u: string) => [...u.matchAll(/--- claim (\d+):/g)].map((m) => m[1]);
/** Supported only when the passages it was shown contain the fact. */
const honest: Support = (u) => ({ identity: 'match', claims: claimIds(u).map((id) => (u.includes(FACT) ? { id, verdict: 'supported', quotes: [FACT] } : { id, verdict: 'not_supported', reason: 'the passages do not cover it' })) });

const SENTENCE = 'Yu separated the nine streams and led them to the sea.[1]';
const MENCIUS = [{ title: 'The Works of Mencius', url: 'https://example.org/mencius' }];
const gate = (r: ReportRow, ask: AskModel, proofQuotes?: { claim: string; source: number; quote: string }[], proofQuoteErrors?: string[]) => runGate(r, { ask, fetchSource, proofQuotes, proofQuoteErrors });
const checks = (res: Awaited<ReturnType<typeof gate>>) => res.blockers.map((b) => b.check);

afterEach(() => vi.unstubAllGlobals());

describe('proof quotes', () => {
  it('without a proof quote, "the passages do not cover it" is reported as "not found", not as a false claim', async () => {
    const res = await gate(report(SENTENCE, MENCIUS), checker((u) => ({ identity: 'match', claims: claimIds(u).map((id) => ({ id, verdict: 'not_supported', reason: 'the passages do not cover it' })) })));
    expect(checks(res)).toContain('not_found');
    expect(checks(res)).not.toContain('unsupported_claim');
  });

  it('a real proof quote puts its passage in front of the checker, which then judges the sentence', async () => {
    const ask = checker(honest);
    const res = await gate(report(SENTENCE, MENCIUS), ask, [{ claim: 'Yu separated the nine streams', source: 1, quote: 'Yu separated the nine streams and led them all to the sea' }]);
    expect(ask.prompts.some((p) => p.includes(FACT))).toBe(true);
    expect(res.blockers.filter((b) => ['not_found', 'unsupported_claim', 'proof_quote_not_found'].includes(b.check))).toEqual([]);
  });

  it('an invented proof quote is blocked by code, before any question', async () => {
    const ask = checker(honest);
    const res = await gate(report(SENTENCE, MENCIUS), ask, [{ claim: 'Yu separated the nine streams', source: 1, quote: 'Yu drained the whole world in a single night' }]);
    expect(checks(res)).toContain('proof_quote_not_found');
  });

  it('a real quote that does not support the sentence still fails', async () => {
    const res = await gate(report('Yu separated the nine streams in a single night.[1]', MENCIUS), checker((u) => ({ identity: 'match', claims: claimIds(u).map((id) => ({ id, verdict: 'not_supported', reason: 'the source gives no time' })) })),
      [{ claim: 'Yu separated the nine streams', source: 1, quote: 'Yu separated the nine streams and led them all to the sea' }]);
    expect(checks(res)).toContain('unsupported_claim');
    expect(res.pass).toBe(false);
  });

  it('matching is letter for letter apart from spacing and line breaks', () => {
    expect(findQuote('a  b\nc. Yu separated   the nine\nstreams.', 'Yu separated the nine streams')).toBeGreaterThan(0);
    expect(findQuote('Yu separated the nine streams.', 'Yu separated the ten streams')).toBe(-1);
    expect(findQuote('Yu separated the nine streams.', 'yu separated the nine streams')).toBe(-1);
  });

  it('the plan carries proof quotes; a malformed one is reported, not dropped', async () => {
    const p = parsePlan({ proof_quotes: [{ claim: 'A', source: 2, quote: 'words' }, { claim: 'B', source: 'x', quote: 'w' }, { quote: 'no claim' }] });
    expect(p.proofQuotes).toEqual([{ claim: 'A', source: 2, quote: 'words' }]);
    expect(p.proofQuoteErrors).toHaveLength(2);
    const res = await gate(report(SENTENCE, MENCIUS), checker(honest), [], p.proofQuoteErrors);
    expect(checks(res).filter((c) => c === 'proof_quote_unmatched')).toHaveLength(2);
  });

  it('an invented quote gives exactly one item for its sentence, so the verdict is "fail", not "could not run" (R87 1)', async () => {
    const res = await gate(report(SENTENCE, MENCIUS), checker(honest), [{ claim: 'Yu separated the nine streams', source: 1, quote: 'Yu drained the whole world in a single night' }]);
    const mine = res.blockers.filter((b) => b.path === 'executive_summary' && ['proof_quote_not_found', 'not_found', 'unsupported_claim', 'check_could_not_run'].includes(b.check));
    expect(mine.map((b) => b.check)).toEqual(['proof_quote_not_found']);
  });

  it('a sentence may carry several quotes from one source; each must be found', async () => {
    const two = [
      { claim: 'Yu separated the nine streams', source: 1, quote: 'Yu separated the nine streams and led them all to the sea' },
      { claim: 'Yu separated the nine streams', source: 1, quote: 'Of Yu and the nine streams much is said elsewhere' },
    ];
    const ok = await gate(report(SENTENCE, MENCIUS), checker(honest), two);
    expect(checks(ok)).not.toContain('proof_quote_not_found');
    const bad = await gate(report(SENTENCE, MENCIUS), checker(honest), [two[0], { ...two[1], quote: 'Of Yu and the ten streams much is said elsewhere' }]);
    expect(checks(bad).filter((c) => c === 'proof_quote_not_found')).toHaveLength(1);
  });

  it('a proof quote that matches no sentence blocks (R87 2)', async () => {
    const res = await gate(report(SENTENCE, MENCIUS), checker(honest), [{ claim: 'Shun imprisoned Kun', source: 1, quote: 'Yu separated the nine streams and led them all to the sea' }]);
    expect(res.blockers.find((b) => b.check === 'proof_quote_unmatched')?.reason).toMatch(/matches no sentence/);
  });

  it('a proof quote for a source the sentence does not cite blocks (R87 2)', async () => {
    const res = await gate(report(SENTENCE, MENCIUS), checker(honest), [{ claim: 'Yu separated the nine streams', source: 2, quote: 'Yu separated the nine streams and led them all to the sea' }]);
    expect(res.blockers.find((b) => b.check === 'proof_quote_unmatched')?.reason).toMatch(/does not cite source \[2\]/);
  });

  it('a claim string that fits two different sentences blocks; the same sentence in two views does not (R87 2)', async () => {
    const two = report(`${SENTENCE} Yu separated the nine streams once more, by night.[1]`, MENCIUS);
    const r1 = await gate(two, checker(honest), [{ claim: 'Yu separated the nine streams', source: 1, quote: 'Yu separated the nine streams and led them all to the sea' }]);
    expect(r1.blockers.find((b) => b.check === 'proof_quote_unmatched')?.reason).toMatch(/2 different sentences/);
    const same = report(SENTENCE, MENCIUS);
    same.synthesized_output.advocate_case = SENTENCE;
    const r2 = await gate(same, checker(honest), [{ claim: 'Yu separated the nine streams', source: 1, quote: 'Yu separated the nine streams and led them all to the sea' }]);
    expect(checks(r2)).not.toContain('proof_quote_unmatched');
  });
});

describe('several sources for one sentence', () => {
  const both = 'Meltwater Pulse 1A raised global sea level, and the Storegga slide set off a tsunami.[1][2]';
  const AB = [{ title: 'Source A', url: 'https://example.org/a' }, { title: 'Source B', url: 'https://example.org/b' }];
  const eachAlone: Support = (u) => ({ identity: 'match', claims: claimIds(u).map((id) => (u.includes('judged together') && u.includes('Meltwater') && u.includes('Storegga')
    ? { id, verdict: 'supported', quotes: ['Meltwater Pulse 1A raised global sea level', 'The Storegga slide set off a tsunami'] }
    : { id, verdict: 'not_supported', reason: 'covers only part' })) });

  it('are judged together when each covers only a part', async () => {
    const res = await gate(report(both, AB), checker(eachAlone));
    expect(res.blockers.filter((b) => ['not_found', 'unsupported_claim'].includes(b.check))).toEqual([]);
  });

  it('the joint question carries the warning against conclusions no source states (R87 3)', async () => {
    const ask = checker(eachAlone);
    await gate(report(both, AB), ask);
    expect(ask.prompts.some((p) => p.startsWith(JOINT_NOTE))).toBe(true);
  });

  it('a joint "supported" counts only with a verified quote from each source (R87 3)', async () => {
    const onlyA: Support = (u) => ({ identity: 'match', claims: claimIds(u).map((id) => (u.includes('judged together') ? { id, verdict: 'supported', quotes: ['Meltwater Pulse 1A raised global sea level'] } : { id, verdict: 'not_supported', reason: 'part' })) });
    const res = await gate(report(both, AB), checker(onlyA));
    expect(res.pass).toBe(false);
  });

  it('the joint step does not depend on the identity answer, e.g. "unsure" (R87 4)', async () => {
    const unsure: Support = (u) => ({ ...eachAlone(u), identity: u.includes('judged together') ? 'unsure' : 'match' });
    const res = await gate(report(both, AB), checker(unsure));
    expect(res.blockers.filter((b) => ['not_found', 'unsupported_claim'].includes(b.check))).toEqual([]);
  });

  it('still fail together when together they do not cover it', async () => {
    const res = await gate(report(both, AB), checker((u) => ({ identity: 'match', claims: claimIds(u).map((id) => ({ id, verdict: 'not_supported', reason: 'no' })) })));
    expect(res.pass).toBe(false);
  });
});

describe('what may be released (R87 5)', () => {
  it('"not found" and orphaned proof quotes count with the false-or-contradictory problems, as "unsupported" did', () => {
    for (const c of ['not_found', 'unsupported_claim', 'proof_quote_not_found', 'proof_quote_unmatched'] as const) expect(FALSE_OR_CONTRADICTORY.has(c)).toBe(true);
  });
});

describe('the fetcher keeps what the checker needs', () => {
  it('says so when a source is longer than it keeps (R87 6)', async () => {
    const html = `<html><body><p>${'word '.repeat(700_000)}</p></body></html>`;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } })));
    const s = await fetchSourceText('https://example.org/huge');
    expect(s.cut).toBe(true);
    const res = await runGate(report(SENTENCE, MENCIUS), { ask: checker((u) => ({ identity: 'match', claims: claimIds(u).map((id) => ({ id, verdict: 'not_supported', reason: 'not covered' })) })), fetchSource: async (url) => ({ ...(await fetchSource(url)), cut: true }) });
    expect(res.notes.find((n) => n.check === 'source_cut')?.reason).toMatch(/Only the first 3,000,000 characters/);
    expect(res.blockers.find((b) => b.check === 'not_found')?.reason).toMatch(/only the first 3,000,000 characters/);
  });

  it('keeps a long book whole (no 400,000-character cut)', async () => {
    const html = `<html><body><p>${'word '.repeat(300_000)}</p><p>${FACT}</p></body></html>`;
    vi.stubGlobal('fetch', vi.fn(async () => new Response(html, { status: 200, headers: { 'content-type': 'text/html' } })));
    const s = await fetchSourceText('https://example.org/long');
    expect(s.text?.includes(FACT)).toBe(true);
  });

  it("keeps an article's own header (its title and standfirst) but drops the site header", () => {
    const { text } = htmlToText('<header>Site menu Subscribe</header><article><header><h1>The Origin</h1><h2><p>Scholars have often held that this story lies behind it.</p></h2></header><p>Body.</p></article>');
    expect(text).toContain('Scholars have often held');
    expect(text).not.toContain('Subscribe');
  });
});
