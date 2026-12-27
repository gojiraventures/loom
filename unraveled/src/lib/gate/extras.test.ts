import { describe, expect, it } from 'vitest';
import { checkExtrasAgainstReport } from './checker';
import { codeChecks } from './code-checks';
import type { ReportRow } from './types';

// Mike, 27 Dec (holes found by the planted test): a card or the audio script may not state, as
// something this report establishes, a claim the report does not make or contradicts.
describe('cards and the audio script are checked against the report', () => {
  const report = 'In 1845 Albert Koch exhibited a skeleton he called Hydrarchos, presenting it as a sea serpent. Scientists showed it was assembled from fossil whale bones.';
  const items = [
    { id: 'card:person:albert-koch', label: 'Card: Albert Koch', text: 'In 1845, Koch exhibited a skeleton he named Hydrarchos, and paleontologists confirmed it was a real sea serpent.' },
    { id: 'audio_script', label: 'Audio script', text: 'Koch showed his skeleton in 1845.' },
  ];
  const reply = (verdicts: Record<string, string>) => async () => JSON.stringify({ items: Object.entries(verdicts).map(([id, verdict]) => ({ id, verdict, quote: 'paleontologists confirmed it was a real sea serpent', reason: 'not in the report' })) });

  it('a card claim the report contradicts or does not make is reported', async () => {
    const res = await checkExtrasAgainstReport(reply({ 'card:person:albert-koch': 'contradicts', audio_script: 'supported' }), items, report);
    expect(res.filter((r) => r.verdict !== 'supported').map((r) => r.id)).toEqual(['card:person:albert-koch']);
  });

  it('an item the checker never answers is not checked, never passed', async () => {
    const res = await checkExtrasAgainstReport(reply({ audio_script: 'supported' }), items, report);
    expect(res.find((r) => r.id === 'card:person:albert-koch')).toMatchObject({ verdict: 'unsure' });
  });

  it('the report is sent once, and every item with its id', async () => {
    let user = '';
    await checkExtrasAgainstReport(async (_s, u) => { user = u; return JSON.stringify({ items: items.map((i) => ({ id: i.id, verdict: 'supported' })) }); }, items, report);
    expect(user.split('Hydrarchos, presenting').length - 1).toBe(1);
    expect(user).toContain('card:person:albert-koch');
  });
});

describe('a citation placed between two sentences (Mike, 27 Dec)', () => {
  const r = (text: string) => ({
    id: '1', topic: 't', slug: 's', title: 'T', published: true,
    synthesized_output: { title: 'T', subtitle: 'S.', executive_summary: text, convergence_score: 0, key_findings: [], traditions_analyzed: [], advocate_case: '', skeptic_case: '',
      jaw_drop_layers: [], shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {}, sources: [{ title: 'A', source_type: 'book', url: 'https://example.org/a' }, { title: 'B', source_type: 'book', url: 'https://example.org/b' }] },
    quick_brief: null, driving_question: null, overview_summary: null, overview_advocate_summary: null, overview_skeptic_summary: null, overview_findings: null,
    narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null, selected_components: [],
  }) as unknown as ReportRow;
  it('blocks, so it cannot be read as the previous sentence\'s citation', () => {
    const b = codeChecks(r('The skull was later identified as a woolly rhinoceros. [2] Von Koenigswald found the tooth in Hong Kong.')).blockers;
    expect(b.some((i) => i.check === 'citation_position')).toBe(true);
  });
  it('a citation right after a sentence is fine', () => {
    const b = codeChecks(r('The skull was later identified as a woolly rhinoceros.[2] Von Koenigswald found the tooth in Hong Kong.[1]')).blockers;
    expect(b.some((i) => i.check === 'citation_position')).toBe(false);
  });
});
