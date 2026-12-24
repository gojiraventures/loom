/**
 * The gate's fail-closed rules, tested with a scripted checker and fake sources.
 * Real-model behaviour on known bad and good examples is measured separately by
 * scripts/gate/eval.mts.
 */
import { describe, expect, it } from 'vitest';
import { runGate } from './gate';
import { assertDifferentLineage } from '@/lib/research/llm/lineage';
import { CHECKER_MODEL, WRITER_MODELS, type AskModel } from './checker';
import { selectPassages, quoteFound } from './passages';
import { htmlToText, type SourceText } from './source-text';
import type { ReportRow } from './types';

const SOURCE_PAGE = 'MKUltra Subproject 68 records. Ewen Cameron served as president of the American Psychiatric Association in 1952 and 1953. ' +
  'Funding for Subproject 68 at the Allan Memorial Institute began in 1957 through the Society for the Investigation of Human Ecology, a CIA front. '.repeat(3) +
  'Cameron described psychic driving in the American Journal of Psychiatry in 1956.';

const INTRO = Array.from({ length: 6 }, (_, i) => `Part ${i + 1}: in 1953 the CIA began MKUltra, a secret program testing drugs on people in the United States and Canada, run through universities and hospitals.`).join(' ');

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
    quick_brief: null, driving_question: null, overview_summary: INTRO, overview_advocate_summary: null, overview_skeptic_summary: null,
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  };
}

const readable = async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', text: SOURCE_PAGE, title: 'Subproject 68', via: 'direct' });

/** A checker that approves everything, quoting real source words. Overrides per check. */
function scripted(over: Partial<Record<'support' | 'pairs' | 'versions' | 'intro' | 'relevance' | 'uncited', (user: string) => unknown>> = {}): AskModel & { prompts: string[] } {
  const prompts: string[] = [];
  const ask = (async (system: string, user: string) => {
    prompts.push(system + user);
    const ids = (re: RegExp) => [...user.matchAll(re)].map((m) => m[1]);
    const kind = system.includes('one cited source') ? 'support' : system.includes('heading, a pull quote') ? 'pairs' : system.includes('short versions') ? 'versions'
      : system.includes('new reader sees only') ? 'intro' : system.includes('report has a topic') ? 'relevance' : 'uncited';
    if (over[kind]) return JSON.stringify(over[kind]!(user));
    switch (kind) {
      case 'support': return JSON.stringify({ identity: 'match', claims: ids(/--- claim (\d+):/g).map((id) => ({ id, verdict: 'supported', quote: 'Funding for Subproject 68 at the Allan Memorial Institute began in 1957' })) });
      case 'pairs': return JSON.stringify({ items: ids(/=== item (\S+) \(/g).map((id) => ({ id, verdict: 'matches' })) });
      case 'versions': return JSON.stringify({ status: 'checked', conflicts: [] });
      case 'intro': return JSON.stringify(Object.fromEntries(['what', 'who', 'when', 'where', 'why'].map((k) => [k, { ok: true, quote: 'the CIA began MKUltra, a secret program' }])));
      case 'relevance': return JSON.stringify({ items: ids(/=== (\S+) \(/g).map((id) => ({ id, verdict: 'on_topic' })) });
      default: return JSON.stringify({ items: ids(/=== (u\d+)/g).map((id) => ({ id, kind: 'interpretation' })) });
    }
  }) as AskModel & { prompts: string[] };
  ask.prompts = prompts;
  return ask;
}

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
    expect(res.blockers.find((b) => b.check === 'unsupported_claim')?.reason).toMatch(/1952-53/);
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
    const ask = scripted({ uncited: (u) => ({ items: [...u.matchAll(/=== (u\d+)\nSENTENCE: ([^\n]*)/g)].map((m) => ({ id: m[1], kind: /1973/.test(m[2]) ? 'fact' : 'interpretation' })) }) });
    const res = await run(r, ask);
    expect(res.blockers.filter((b) => b.check === 'uncited_fact').map((b) => b.excerpt)).toEqual(['Gottlieb destroyed the files in January 1973.']);
  });

  it('an intro that does not say when or where is blocked', async () => {
    const ask = scripted({ intro: () => ({ what: { ok: true, quote: 'the CIA began MKUltra' }, who: { ok: true, quote: 'the CIA began MKUltra' }, when: { ok: false }, where: { ok: false }, why: { ok: true, quote: 'the CIA began MKUltra' } }) });
    expect((await run(report(), ask)).blockers.find((b) => b.check === 'unclear_intro')?.reason).toMatch(/when, where/);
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
