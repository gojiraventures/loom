/**
 * The gate's fail-closed rules, tested with a scripted checker and fake sources.
 * Real-model behaviour on known bad and good examples is measured separately by
 * scripts/gate/eval.mts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGate } from './gate';
import { assertDifferentLineage } from '@/lib/research/llm/lineage';
import { askOpenAI, CHECKER_MODEL, WRITER_MODELS, type AskModel } from './checker';
import { selectPassages, quoteFound } from './passages';
import { htmlToText, type SourceText } from './source-text';
import type { ReportRow } from './types';

const SOURCE_PAGE = 'MKUltra Subproject 68 records. Ewen Cameron served as president of the American Psychiatric Association in 1952 and 1953. ' +
  'Funding for Subproject 68 at the Allan Memorial Institute began in 1957 through the Society for the Investigation of Human Ecology, a CIA front. '.repeat(3) +
  'Cameron described psychic driving in the American Journal of Psychiatry in 1956.';

const INTRO = [
  'In 1953 the CIA began MKUltra, a secret program testing drugs on people in the United States and Canada, run through universities and hospitals.',
  'Subjects were often not told what they were given, and some never learned they had been part of an experiment at all.',
  'Funding moved through front foundations so that researchers and their institutions could deny any link to the agency.',
  'Most records were destroyed in 1973 on the order of director Richard Helms, which left large gaps in what can be known.',
  'About 20,000 financial documents survived by accident and were found in 1977 after a request under the Freedom of Information Act.',
  'Senate hearings that year put the program on the public record and led to the first official accounts of its scope.',
].join(' ');

function report(): ReportRow {
  return {
    id: '1', topic: 'mk', slug: 'mkultra', title: 'MKUltra', published: true,
    synthesized_output: {
      title: 'MKUltra', subtitle: 'The paper trail.', executive_summary: 'Subproject 68 funding began in 1957.[1]',
      convergence_score: 0, key_findings: [{ finding: 'Cameron led the APA in 1952 and 1953.[1]', evidence_types: ['textual'] }] as never,
      traditions_analyzed: [], advocate_case: 'Funding began in 1957.[1]', skeptic_case: 'Cameron published psychic driving in 1956.[1]',
      jaw_drop_layers: [{ level: 1, title: 'Cameron Published His Methods', content: 'Cameron described psychic driving in a journal in 1956.[1]', evidence_hook: 'Cameron published his method openly.' }],
      shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {},
      sources: [{ title: 'MKUltra Subproject 68 records', author: 'CIA', year: 1977, source_type: 'government_record', url: 'https://example.org/sp68', credibility_tier: 1, annotation: 'WRITER_SUMMARY_SENTINEL' } as never],
    },
    quick_brief: null, driving_question: null, overview_summary: INTRO, overview_advocate_summary: 'Funding began in 1957.', overview_skeptic_summary: 'Cameron published psychic driving in 1956.',
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  };
}

const readable = async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', text: SOURCE_PAGE, title: 'Subproject 68', via: 'direct' });

/** A checker that approves everything, quoting real source words. Overrides per check. */
function scripted(over: Partial<Record<'support' | 'pairs' | 'versions' | 'intro' | 'relevance' | 'uncited' | 'numbers', (user: string) => unknown>> = {}): AskModel & { prompts: string[] } {
  const prompts: string[] = [];
  const ask = (async (system: string, user: string) => {
    prompts.push(system + user);
    const ids = (re: RegExp) => [...user.matchAll(re)].map((m) => m[1]);
    const kind = system.includes('one cited source') ? 'support' : system.includes('heading, a pull quote') ? 'pairs' : system.includes('dates and numbers') ? 'numbers' : system.includes('short versions') ? 'versions'
      : system.includes('new reader sees') ? 'intro' : system.includes('report has a topic') ? 'relevance' : 'uncited';
    if (over[kind]) return JSON.stringify(over[kind]!(user));
    switch (kind) {
      case 'support': return JSON.stringify({ identity: 'match', claims: ids(/--- claim (\d+):/g).map((id) => ({ id, verdict: 'supported', quote: 'Funding for Subproject 68 at the Allan Memorial Institute began in 1957' })) });
      case 'pairs': return JSON.stringify({ items: ids(/=== item (\S+) \(/g).map((id) => ({ id, verdict: 'matches' })) });
      case 'versions': return JSON.stringify({ status: 'checked', conflicts: [] });
      case 'intro': return JSON.stringify(INTRO_OK);
      case 'numbers': return JSON.stringify({ status: 'checked', issues: [] });
      case 'relevance': return JSON.stringify({ items: ids(/=== (\S+) \(/g).map((id) => ({ id, verdict: 'on_topic' })) });
      default: return JSON.stringify({ items: ids(/=== (u\d+)/g).map((id) => ({ id, kind: 'fine' })) });
    }
  }) as AskModel & { prompts: string[] };
  ask.prompts = prompts;
  return ask;
}

const INTRO_OK = { who: ['the CIA'], when: ['in 1953'], where: ['the United States and Canada'], where_needed: true, what: { ok: true, quote: 'the CIA began MKUltra, a secret program' }, why: { ok: true, quote: 'a secret program testing drugs on people' } };

const run = (r: ReportRow, ask: AskModel, fetchSource = readable) => runGate(r, { ask, fetchSource });
const checks = async (p: ReturnType<typeof run>) => (await p).blockers.map((b) => b.check);

describe('publishing gate: fail closed', () => {
  it('passes only when every check ran and found nothing', async () => {
    const res = await run(report(), scripted());
    expect(res.blockers).toEqual([]);
    expect(res.pass).toBe(true);
  });

  it('never shows the checker the writer\'s summary of a source', async () => {
    const ask = scripted();
    await run(report(), ask);
    expect(ask.prompts.length).toBeGreaterThan(0);
    expect(ask.prompts.join('\n')).not.toContain('WRITER_SUMMARY_SENTINEL');
  });

  it('gives the checker the fetched source text', async () => {
    const ask = scripted();
    await run(report(), ask);
    expect(ask.prompts.some((p) => p.includes('Society for the Investigation of Human Ecology'))).toBe(true);
  });

  it('blocks when the checker is unsure', async () => {
    const ask = scripted({ support: (u) => ({ identity: 'match', claims: [...u.matchAll(/--- claim (\d+):/g)].map((m) => ({ id: m[1], verdict: 'unsure' })) }) });
    const res = await run(report(), ask);
    expect(res.pass).toBe(false);
    expect(res.blockers.map((b) => b.check)).toContain('check_could_not_run');
  });

  it('blocks a "supported" verdict whose quote is not in the source', async () => {
    const ask = scripted({ support: (u) => ({ identity: 'match', claims: [...u.matchAll(/--- claim (\d+):/g)].map((m) => ({ id: m[1], verdict: 'supported', quote: 'Cameron knew the CIA was paying for his research all along' })) }) });
    expect(await checks(run(report(), ask))).toContain('check_could_not_run');
  });

  it('F09 Vatican: support drawn from two places on the page passes when each quote is really there', async () => {
    const ask = scripted({ support: (u) => ({ identity: 'match', claims: [...u.matchAll(/--- claim (\d+):/g)].map((m) => ({ id: m[1], verdict: 'supported', quotes: ['Ewen Cameron served as president of the American Psychiatric Association', 'Funding for Subproject 68 at the Allan Memorial Institute began in 1957'] })) }) });
    expect((await run(report(), ask)).blockers).toEqual([]);
  });

  it('…and is not trusted when any one of the quotes is not on the page', async () => {
    const ask = scripted({ support: (u) => ({ identity: 'match', claims: [...u.matchAll(/--- claim (\d+):/g)].map((m) => ({ id: m[1], verdict: 'supported', quotes: ['Funding for Subproject 68 at the Allan Memorial Institute began in 1957', 'Cameron knew the CIA was paying him'] })) }) });
    expect(await checks(run(report(), ask))).toContain('check_could_not_run');
  });

  it('blocks when the checker call fails, with a plain reason', async () => {
    const ask = (async () => { throw new Error('checker call failed (HTTP 500)'); }) as AskModel;
    const res = await run(report(), ask);
    expect(res.pass).toBe(false);
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /HTTP 500/.test(b.reason))).toBe(true);
  });

  it('blocks when a cited source cannot be read', async () => {
    const res = await run(report(), scripted(), async (url) => ({ url, status: 403, verdict: 'blocked', text: null, title: null, via: null, why_unreadable: 'the site refused access (HTTP 403); no archived copy exists' }));
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /HTTP 403/.test(b.reason))).toBe(true);
  });

  it('blocks a broken link', async () => {
    expect(await checks(run(report(), scripted(), async (url) => ({ url, status: 404, verdict: 'dead', text: null, title: null, via: null, why_unreadable: 'broken' })))).toContain('dead_link');
  });
});

describe('publishing gate: what the checker finds', () => {
  it('Cameron: a claim the source contradicts is blocked', async () => {
    const r = report();
    r.synthesized_output.jaw_drop_layers[0].content = 'Cameron, while president of the American Psychiatric Association, was simultaneously running Subproject 68.[1]';
    const ask = scripted({ support: (u) => ({ identity: 'match', claims: [...u.matchAll(/--- claim (\d+): ([^\n]*)/g)].map((m) => (/simultaneously/.test(m[2]) ? { id: m[1], verdict: 'not_supported', reason: 'He was president in 1952-53; funding began in 1957.' } : { id: m[1], verdict: 'supported', quote: 'began in 1957 through the Society for the Investigation of Human Ecology' })) }) });
    const res = await run(r, ask);
    expect(res.blockers.find((b) => b.check === 'not_found')?.reason).toMatch(/1952-53/);   // R86 2: "not covered" without a proof quote
  });

  it('Genesis album: a link to the wrong work blocks every claim that relies on it', async () => {
    const ask = scripted({ support: (u) => ({ identity: 'mismatch', identity_reason: 'the page is about a 1983 music album', claims: [...u.matchAll(/--- claim (\d+):/g)].map((m) => ({ id: m[1], verdict: 'supported', quote: 'Funding for Subproject 68 at the Allan Memorial Institute began in 1957' })) }) });
    const res = await run(report(), ask);
    expect(res.blockers.map((b) => b.check)).toContain('wrong_source');
    expect(res.blockers.filter((b) => b.check === 'check_could_not_run').length).toBeGreaterThan(0);
  });

  it('MKUltra pull quote: "secretly billing the CIA" is overstated', async () => {
    const ask = scripted({ pairs: (u) => ({ items: [...u.matchAll(/=== item (\S+) \(/g)].map((m) => ({ id: m[1], verdict: m[1].endsWith('evidence_hook') ? 'overstated' : 'matches', reason: '"secretly billing" is not in the text' })) }) });
    expect(await checks(run(report(), ask))).toContain('overstated');
  });

  it('Paperclip: a short version that contradicts the full report', async () => {
    const r = report();
    r.overview_findings = ['The V-2 killed roughly 9,000 people.'];
    r.synthesized_output.jaw_drop_layers[0].content = 'The V-2 killed a little over 5,000 people.[1]';
    const ask = scripted({ versions: () => ({ status: 'checked', conflicts: [{ id: '@overview_findings.0', short_quote: 'killed roughly 9,000 people', full_quote: 'killed a little over 5,000 people', reason: 'Different death toll.' }] }) });
    expect(await checks(run(r, ask))).toContain('versions_disagree');
  });

  it('a contradiction the checker cannot quote is not trusted, and still blocks', async () => {
    const ask = scripted({ versions: () => ({ status: 'checked', conflicts: [{ id: '@overview_summary', short_quote: 'words that are not there', full_quote: 'nor here', reason: 'x' }] }) });
    const res = await run(report(), ask);
    expect(res.blockers.map((b) => b.check)).toContain('check_could_not_run');
    expect(res.blockers.map((b) => b.check)).not.toContain('versions_disagree');
  });

  it('Giza: an off-topic section is blocked', async () => {
    const ask = scripted({ relevance: (u) => ({ items: [...u.matchAll(/=== (\S+) \(/g)].map((m) => ({ id: m[1], verdict: 'off_topic', reason: 'About Aboriginal coastline memory, not the pyramid.' })) }) });
    expect(await checks(run(report(), ask))).toContain('off_topic');
  });

  it('an uncited factual sentence is blocked; interpretation is not', async () => {
    const r = report();
    r.synthesized_output.jaw_drop_layers[0].content = 'Cameron described psychic driving in a journal in 1956.[1] Gottlieb destroyed the files in January 1973. That silence is the story.';
    const ask = scripted({ uncited: (u) => ({ items: [...u.matchAll(/=== (u\d+)\nSENTENCE: ([^\n]*)/g)].map((m) => ({ id: m[1], kind: /1973/.test(m[2]) ? 'needs_citation' : 'fine' })) }) });
    const res = await run(r, ask);
    expect(res.blockers.filter((b) => b.check === 'uncited_fact').map((b) => b.excerpt)).toEqual(['Gottlieb destroyed the files in January 1973.']);
  });

  it('an intro is failed only after the checker lists what it found, and the reason shows it', async () => {
    const r = report();
    r.overview_summary = 'Part 1: a secret program tested drugs on people. '.repeat(20);
    const ask = scripted({ intro: () => ({ ...INTRO_OK, who: [], when: [], where: [], where_needed: true }) });
    const reason = (await run(r, ask)).blockers.find((b) => b.check === 'unclear_intro')?.reason ?? '';
    expect(reason).toMatch(/who, when, where/);
    expect(reason).toMatch(/Found: nothing for who; nothing for when; nothing for where/);
  });

  it('BI03 Resonant temple: "Malta, Ireland, and Egypt" counts as where', async () => {
    const ask = scripted({ intro: () => ({ ...INTRO_OK, where: ['United States and Canada'], where_needed: true }) });
    expect(await checks(run(report(), ask))).not.toContain('unclear_intro');
  });

  it('BI01/BI02: a name the checker lists is checked against the text; one it invents does not count', async () => {
    const ask = scripted({ intro: () => ({ ...INTRO_OK, who: ['Niels Finsen'] }) });
    expect((await run(report(), ask)).blockers.find((b) => b.check === 'unclear_intro')?.reason).toMatch(/who/);
  });

  it('a year in the opening is "when", whatever the checker says', async () => {
    const ask = scripted({ intro: () => ({ ...INTRO_OK, when: [] }) });
    expect(await checks(run(report(), ask))).not.toContain('unclear_intro');
  });

  it('a checker that does not list what it found cannot fail the intro: the check could not run', async () => {
    const ask = scripted({ intro: () => ({ what: { ok: false }, who: { ok: false }, when: { ok: false }, where: { ok: false }, why: { ok: false } }) });
    const res = await run(report(), ask);
    expect(res.blockers.map((b) => b.check)).not.toContain('unclear_intro');
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /did not list/.test(b.reason))).toBe(true);
  });

  it('"where" is required only when place matters', async () => {
    const ask = scripted({ intro: () => ({ ...INTRO_OK, where: [], where_needed: false }) });
    expect(await checks(run(report(), ask))).not.toContain('unclear_intro');
  });

  it('I4 Sitchin: the intro check sees the background section shown under the intro', async () => {
    const r = report();
    r.origin_context = 'In 1976 he published The 12th Planet. BACKGROUND_SENTINEL';
    const ask = scripted();
    await run(r, ask);
    expect(ask.prompts.find((p) => p.includes('new reader sees'))).toContain('BACKGROUND_SENTINEL');
  });
});

describe('publishing gate: rules from the 24 Dec review of 50 flags', () => {
  it('F01 Christianity: the version check is told a hook the next lines correct is not a contradiction', async () => {
    const ask = scripted();
    await run(report(), ask);
    expect(ask.prompts.find((p) => p.includes('short versions'))).toMatch(/hook/i);
  });

  it('F06 Sky beings: the citation check asks only about claims that matter, with the whole paragraph as context', async () => {
    const r = report();
    r.synthesized_output.executive_summary = 'Sky-being narratives from different traditions feature motifs such as descent from the sky and unusual offspring. These motifs do not always occur together. Nunn and Reid present stories from 21 locations.[1]';
    const ask = scripted();
    await run(r, ask);
    const p = ask.prompts.find((x) => x.includes('without a citation'))!;
    expect(p).toMatch(/claims? that matters?/i);
    expect(p).toContain('Nunn and Reid present stories from 21 locations');
  });

  it('F09 Vatican: each source is checked against the words its marker is attached to', async () => {
    const r = report();
    r.synthesized_output.sources.push({ title: 'Brother Astronomer', author: 'Consolmagno', year: 2014, source_type: 'book', url: 'https://example.org/b', credibility_tier: 2 } as never);
    r.synthesized_output.jaw_drop_layers[0].content = "Fr. Funes's 2008 statement in L'Osservatore Romano [1] and the 2014 book coauthored by Br. Guy Consolmagno and Fr. Paul Mueller [2] are primary sources, not leaks.";
    const ask = scripted();
    await run(r, ask, async (url) => ({ url, status: 200, verdict: 'ok', text: url.endsWith('/b') ? 'Brother Astronomer by Guy Consolmagno. '.repeat(30) : SOURCE_PAGE, title: url.endsWith('/b') ? 'Brother Astronomer' : 'Subproject 68', via: 'direct' }));
    const p1 = ask.prompts.find((p) => p.includes('CITED SOURCE [1]') && p.includes('Funes'))!;
    expect(p1).toMatch(/PART CITED TO THIS SOURCE: Fr\. Funes's 2008 statement in L'Osservatore Romano\n/);
    expect(p1).toContain('Br. Guy Consolmagno and Fr. Paul Mueller'); // the whole sentence is still shown
    const p2 = ask.prompts.find((p) => p.includes('CITED SOURCE [2]') && p.includes('Funes'))!;
    expect(p2).toMatch(/PART CITED TO THIS SOURCE: and the 2014 book coauthored by Br\. Guy Consolmagno and Fr\. Paul Mueller are primary sources, not leaks\./);
  });

  it('F10 Giza: passages are whole sentences with the sentences around them', () => {
    const filler = Array.from({ length: 60 }, (_, i) => `Filler sentence number ${i} about stone blocks and survey teams.`).join(' ');
    const doc = `${filler} Here we report the discovery of a large void above the Grand Gallery using three muon detection technologies. The void's structure and function remain unknown and need further study. ${filler}`;
    const [p] = selectPassages(doc, 'Three detector technologies confirm the void measurement; they do not confirm the interpretation.');
    expect(p.text).toMatch(/^[A-Z]/);
    expect(p.text).toMatch(/[.!?]$/);
    expect(p.text).toContain('remain unknown and need further study.');
  });

  it('a checker that skips an item is asked again before anything fails', async () => {
    let calls = 0;
    const ask = scripted({ pairs: (u) => { calls++; const ids = [...u.matchAll(/=== item (\S+) \(/g)].map((m) => m[1]); return { items: (calls === 1 ? ids.slice(1) : ids).map((id) => ({ id, verdict: 'matches' })) }; } });
    const res = await run(report(), ask);
    expect(calls).toBe(2);
    expect(res.blockers).toEqual([]);
  });

  it('a reply that is not JSON is retried before anything fails', async () => {
    let calls = 0;
    const base = scripted();
    const ask = (async (system: string, user: string) => (system.includes('report has a topic') && ++calls === 1 ? 'sorry, no' : base(system, user))) as AskModel;
    const res = await run(report(), ask);
    expect(calls).toBe(2);
    expect(res.blockers).toEqual([]);
  });

  it('a checker that still does not answer after the rerun blocks, with a plain reason', async () => {
    const ask = scripted({ relevance: () => ({ items: [] }) });
    const res = await run(report(), ask);
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /not checked/.test(b.reason))).toBe(true);
  });
});

describe('publishing gate: rules from the round-2 review', () => {
  it('BF02 Paperclip: debate teasers are checked against the whole report, not only their section', async () => {
    const r = report();
    r.overview_advocate_summary = 'The Saturn V traces to a weapon built by slave labor.';
    const ask = scripted();
    await run(r, ask);
    expect(ask.prompts.find((p) => p.includes('short versions') && !p.includes('dates and numbers'))).toContain('The Saturn V traces to a weapon built by slave labor.');
    expect(ask.prompts.find((p) => p.includes('heading, a pull quote') && p.includes('slave labor'))).toMatch(/same subject/);
  });

  it('BF09 Lion attack: the version check is told "described in" is not "happened in"', async () => {
    const ask = scripted();
    await run(report(), ask);
    expect(ask.prompts.find((p) => p.includes('short versions') && !p.includes('dates and numbers'))).toMatch(/described.*is not when it happened/i);
  });

  it('BF19 Polynesia: when only the abstract is readable, "does not support" becomes "can\'t confirm"', async () => {
    const abstractPage = async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', title: 'Subproject 68 | Nature', via: 'direct',
      text: `Advertisement Abstract ${SOURCE_PAGE} Access options Subscribe to this journal Receive 51 print issues. References 1. Smith.` });
    const ask = scripted({ support: (u) => ({ identity: 'match', claims: [...u.matchAll(/--- claim (\d+):/g)].map((m) => ({ id: m[1], verdict: 'not_supported', reason: 'not in the passages' })) }) });
    const res = await run(report(), ask, abstractPage);
    expect(res.blockers.map((b) => b.check)).not.toContain('unsupported_claim');
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /only the abstract.*can't confirm/i.test(b.reason))).toBe(true);
    expect(ask.prompts.find((p) => p.includes('one cited source'))).toMatch(/ONLY THE ABSTRACT/);
  });

  it('BF17/BF19: dates and numbers are checked across the whole report, quotes verified', async () => {
    const r = report();
    r.quick_brief = 'About 20,000 pages survived.';
    r.synthesized_output.jaw_drop_layers[0].content = 'Some 16,000 pages survived the purge.[1]';
    const ask = scripted({ numbers: (u) => ({ status: 'checked', issues: [
      { quote: 'About 20,000 pages survived.', other_quote: 'Some 16,000 pages survived the purge.', reason: 'Two different page counts.' },
      { quote: 'eight centuries before Columbus', reason: 'not in the text' },
    ], echo: u.length }) });
    const res = await run(r, ask);
    expect(res.blockers.filter((b) => b.check === 'numbers_wrong').map((b) => b.reason)).toEqual([expect.stringMatching(/Two different page counts/)]);
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /could not be found/.test(b.reason))).toBe(true);
    expect(ask.prompts.find((p) => p.includes('dates and numbers'))).toContain('About 20,000 pages survived.');
  });
});

describe('publishing gate: checker account problems', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  it('24 Dec: out of credits stops at once with a plain reason (it was retried 5 times with growing waits)', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'k');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: 'credit_balance_exhausted', message: 'You have no credits remaining.' } }), { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(askOpenAI('s', 'u')).rejects.toThrow(/out of credits/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('publishing gate: independence and plumbing', () => {
  it('the checker is a different model family from every writer', () => {
    for (const w of WRITER_MODELS) expect(() => assertDifferentLineage(w, CHECKER_MODEL)).not.toThrow();
    expect(() => assertDifferentLineage('claude-opus-5-5', 'claude-sonnet-4-6')).toThrow();
  });

  it('picks the source passage that mentions the claim', () => {
    const doc = `${'Unrelated filler about weather and crops. '.repeat(80)}Funding for Subproject 68 began in 1957 through a CIA front. ${'More filler about trade routes. '.repeat(80)}`;
    expect(selectPassages(doc, 'Subproject 68 funding began in 1957')[0].text).toContain('Subproject 68 began in 1957');
  });

  it('matches quotes despite spacing and punctuation differences', () => {
    expect(quoteFound('president of the  American Psychiatric Association, in 1952', SOURCE_PAGE.replace(' in 1952', ', in 1952'))).toBe(true);
    expect(quoteFound('he knew the CIA paid', SOURCE_PAGE)).toBe(false);
  });

  it('CIA Reading Room: site boilerplate without the document counts as unreadable, not as the writer\'s error', async () => {
    const res = await run(report(), scripted(), async (url) => ({ url, status: 200, verdict: 'ok', text: 'Freedom of Information Act Electronic Reading Room. An official website of the United States government. '.repeat(20), title: 'CIA FOIA', via: 'direct' }));
    expect(res.blockers.map((b) => b.check)).not.toContain('unsupported_claim');
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /does not show the cited work/.test(b.reason))).toBe(true);
  });

  it('reads page text without scripts or navigation', () => {
    const { title, text } = htmlToText('<html><head><title>Genesis (album) - Wikipedia</title><script>var x=1</script></head><body><nav>Menu</nav><p>Genesis is the twelfth studio album by the English rock band Genesis.</p></body></html>');
    expect(title).toBe('Genesis (album) - Wikipedia');
    expect(text).toBe('Genesis is the twelfth studio album by the English rock band Genesis.');
  });
});

describe('fix list (25 Dec): a recorded repair that was never made blocks the report', () => {
  it('blocks while a fix item is open, passes once none are open', async () => {
    const open = await runGate(report(), { ask: scripted(), fetchSource: readable, openFixes: [{ id: 7, field: 'sources.12', error: 'Reference [13] has the wrong title (should be Early Christian and Byzantine Architecture).' }] });
    expect(open.pass).toBe(false);
    expect(open.blockers.map((b) => b.check)).toContain('open_fix_item');
    const none = await runGate(report(), { ask: scripted(), fetchSource: readable, openFixes: [] });
    expect(none.pass).toBe(true);
  });
});

describe('every cited part of a sentence must be supported by one of its own sources (Mike, 27 Dec)', () => {
  // The checker supports any part except the false one, which mentions a Nobel Prize.
  const partChecker = () => scripted({ support: (user) => ({ identity: 'match', claims: user.split('--- claim ').slice(1).map((b) => {
    const id = b.match(/^(\d+):/)![1];
    const part = (b.match(/PART CITED TO THIS SOURCE: (.*)/) ?? b.match(/^\d+: (.*)/))![1];
    return /Nobel/.test(part) ? { id, verdict: 'not_supported', reason: 'not in the source' } : { id, verdict: 'supported', quote: 'Funding for Subproject 68 at the Allan Memorial Institute began in 1957' };
  }) }) });
  const unsupported = async (r: ReportRow) => (await run(r, partChecker())).blockers.filter((b) => b.check === 'not_found');   // R86 2: "not covered" without a proof quote

  it('text after a repeated citation of the same source is checked', async () => {
    const r = report();
    r.synthesized_output.skeptic_case = 'Cameron published psychic driving in 1956,[1] and he later won a Nobel Prize.[1]';
    const u = await unsupported(r);
    expect(u).toHaveLength(1);
    expect(u[0].reason).toMatch(/Nobel/);
  });

  it('a part cited to another source does not pass because the first part is supported', async () => {
    const r = report();
    r.synthesized_output.sources = [...r.synthesized_output.sources!, { ...r.synthesized_output.sources![0], title: 'MKUltra Subproject 68 records', year: 1978 } as never];
    r.synthesized_output.skeptic_case = 'Funding began in 1957,[1] and Cameron won a Nobel Prize.[2]';
    const u = await unsupported(r);
    expect(u).toHaveLength(1);
    expect(u[0].reason).toMatch(/Nobel/);
  });

  it('a sentence whose parts are all supported still passes', async () => {
    const r = report();
    r.synthesized_output.skeptic_case = 'Cameron published psychic driving in 1956,[1] and funding began in 1957.[1]';
    expect(await unsupported(r)).toEqual([]);
  });
});

describe('a citation that is not the work at its link always blocks (Mike, 27 Dec)', () => {
  const withDoi = (url: string, title = 'MKUltra Subproject 68 records') => { const r = report(); r.synthesized_output.sources = [{ ...r.synthesized_output.sources![0], url, title, author: 'Smith, John', year: 1977 } as never]; return r; };
  it('a DOI that is not registered blocks', async () => {
    const res = await runGate(withDoi('https://doi.org/10.1234/fake'), { ask: scripted(), fetchSource: readable, lookupDoi: async () => null });
    expect(res.blockers.some((b) => b.check === 'citation_not_found')).toBe(true);
  });
  it('a DOI registered to a different work blocks', async () => {
    const res = await runGate(withDoi('https://doi.org/10.1234/other'), { ask: scripted(), fetchSource: readable, lookupDoi: async () => ({ title: 'Early fossil record of Euarthropoda', families: ['Daley'], year: 2018 }) });
    expect(res.blockers.some((b) => b.check === 'citation_mismatch')).toBe(true);
  });
  it('a registry that does not answer needs a sign-off, not a pass', async () => {
    const res = await runGate(withDoi('https://doi.org/10.1234/x'), { ask: scripted(), fetchSource: readable, lookupDoi: async () => 'unavailable' });
    expect(res.blockers.some((b) => b.check === 'check_could_not_run' && /could not be read: the DOI registry did not answer/.test(b.reason))).toBe(true);
  });
  it('the right work passes', async () => {
    const res = await runGate(withDoi('https://doi.org/10.1234/ok'), { ask: scripted(), fetchSource: readable, lookupDoi: async () => ({ title: 'MKUltra Subproject 68 records', families: ['Smith'], year: 1977 }) });
    expect(res.blockers.filter((b) => /citation_/.test(b.check))).toEqual([]);
  });
});
