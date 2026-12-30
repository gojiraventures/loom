/**
 * R104 2 (draft): the intro is the first thing a reader sees, and its cited sentences were never checked
 * against their sources, so a removed claim restated there could never pass and a wrong one never failed.
 * The intro is now a source-checked field, like the body.
 */
import { describe, expect, it } from 'vitest';
import { runGate, SOURCE_CHECKED_ROLES } from './gate';
import type { AskModel } from './checker';
import type { SourceText } from './source-text';
import type { ReportRow } from './types';

const FACT = 'Ngurunderi chased his two wives along a strip of land to Kangaroo Island.';
const PAGE = `University news. ${'The university publishes its news each week. '.repeat(20)}${FACT}`;
const fetchSource = async (url: string): Promise<SourceText> => ({ url, status: 200, verdict: 'ok', text: PAGE, title: 'University news', via: 'direct' });

function report(intro: string): ReportRow {
  return {
    id: '1', topic: 't', slug: 't', title: 'T', published: true,
    synthesized_output: {
      title: 'T', subtitle: 'S.', executive_summary: 'Body.', convergence_score: 0, key_findings: [] as never,
      traditions_analyzed: [], advocate_case: '', skeptic_case: '', jaw_drop_layers: [],
      shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {},
      sources: [{ title: 'University news', author: null, year: 2023, source_type: 'website', url: 'https://example.org/news', credibility_tier: 2 }] as never,
    },
    quick_brief: null, driving_question: null, overview_summary: intro, overview_advocate_summary: null, overview_skeptic_summary: null,
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  };
}
/** Supported only when the passages shown hold the fact. */
const ask = (async (system: string, user: string) => {
  const ids = (re: RegExp) => [...user.matchAll(re)].map((m) => m[1]);
  if (system.includes('one cited source')) return JSON.stringify({ identity: 'match', claims: ids(/--- claim (\d+):/g).map((id) => (user.includes(FACT) && /Kangaroo Island/.test(user.split(`--- claim ${id}:`)[1]?.split('\n')[0] ?? '')
    ? { id, verdict: 'supported', quotes: [FACT] } : { id, verdict: 'not_supported', reason: 'the passages do not cover it' })) });
  if (system.includes('heading, a pull quote')) return JSON.stringify({ items: ids(/=== item (\S+) \(/g).map((id) => ({ id, verdict: 'matches' })) });
  if (system.includes('short versions')) return JSON.stringify({ status: 'checked', conflicts: [] });
  if (system.includes('dates and numbers')) return JSON.stringify({ status: 'checked', issues: [] });
  if (system.includes('report has a topic')) return JSON.stringify({ items: ids(/=== (\S+) \(/g).map((id) => ({ id, verdict: 'on_topic' })) });
  if (system.includes('new reader sees')) return JSON.stringify({ who: [], when: [], where: [], where_needed: false, what: { ok: true, quote: '' }, why: { ok: true, quote: '' } });
  return JSON.stringify({ items: ids(/=== (u\d+)/g).map((id) => ({ id, kind: 'fine' })) });
}) as AskModel;
const onIntro = (r: Awaited<ReturnType<typeof runGate>>) => r.blockers.filter((b) => b.path === '@overview_summary' && ['unsupported_claim', 'not_found'].includes(b.check));

describe('the intro is checked against its sources (R104 2)', () => {
  it('intro is a source-checked role', () => {
    expect(SOURCE_CHECKED_ROLES).toContain('intro');
  });
  it('a cited intro sentence its source supports is confirmed', async () => {
    const r = await runGate(report('Ngurunderi chased his two wives toward Kangaroo Island.[1] It is an old story.'), { ask, fetchSource });
    expect(onIntro(r)).toEqual([]);
    expect(r.supported?.some((s) => s.path === '@overview_summary')).toBe(true);
  });
  it('a cited intro sentence its source does not support blocks', async () => {
    const r = await runGate(report('The sea rose 120 meters in a single night.[1] It is an old story.'), { ask, fetchSource });
    expect(onIntro(r).map((b) => b.check)).toEqual(['not_found']);
  });
});
