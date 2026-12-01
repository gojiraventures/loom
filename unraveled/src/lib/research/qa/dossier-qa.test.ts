import { describe, it, expect } from 'vitest';
import { deterministicIssues, trimToLastSentence } from './dossier-qa';
import type { SynthesizedOutput } from '@/lib/research/types';

const base = (over: Partial<SynthesizedOutput> = {}) => ({
  synthesized_output: {
    title: 'T', subtitle: '', executive_summary: 'A complete summary. It ends properly [1].',
    key_findings: [{ finding: 'One full finding.' }, { finding: 'Two full finding.' }, { finding: 'Three full finding.' }],
    advocate_case: 'Fine.', skeptic_case: 'Fine.', jaw_drop_layers: [], open_questions: [],
    how_cultures_describe: {}, sources: Array.from({ length: 6 }, (_, i) => ({ title: `S${i}` })),
    ...over,
  } as unknown as SynthesizedOutput,
  quick_brief: 'A brief.',
  driving_question: 'Why?',
});

describe('trimToLastSentence', () => {
  it('cuts a truncated tail back to the last full sentence, keeping citations', () => {
    expect(trimToLastSentence('First point holds [2]. Second point was cut off at the Wardencly'))
      .toBe('First point holds [2].');
  });
  it('returns empty when there is no complete sentence', () => {
    expect(trimToLastSentence('From the vantage point of WWII-era national security')).toBe('');
  });
});

describe('deterministicIssues', () => {
  it('passes a clean article', () => {
    expect(deterministicIssues(base())).toEqual([]);
  });
  it('flags truncation, IDs, score talk, self-reference and citation overflow', () => {
    const kinds = deterministicIssues(base({
      executive_summary: 'The convergence score of 62 says a lot (finding b7119a30). The specialist agents declined [9].',
      key_findings: [{ finding: 'Rosslyn Chapel, built by William Sinclair between 1446 and approximately 1' }, { finding: 'Ok.' }, { finding: 'Ok.' }] as never,
    })).map((i) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(['truncated', 'artifact', 'self_reference', 'citations']));
  });
});
