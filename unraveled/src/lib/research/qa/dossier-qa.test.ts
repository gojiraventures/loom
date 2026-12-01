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

import { planRemovals } from './dossier-qa';

describe('planRemovals', () => {
  const out = () => ({
    executive_summary: 'Giants appear worldwide [1]. A Smithsonian program examined every skeleton for 40 years [2]. Scholars disagree.',
    key_findings: [{ finding: 'A' }, { finding: 'B' }, { finding: 'C' }, { finding: 'D' }],
    how_cultures_describe: { Greek: 'x.', Haudenosaunee: 'y.' },
  }) as unknown as SynthesizedOutput;

  it('removes a flagged sentence, list item and map entry', () => {
    const o = out();
    const plan = planRemovals(o, [
      { path: 'executive_summary', kind: 'unsupported', severity: 'high', excerpt: 'A Smithsonian program examined every skeleton', issue: 'x' },
      { path: 'key_findings.1.finding', kind: 'factual', severity: 'high', issue: 'x' },
      { path: 'how_cultures_describe.Haudenosaunee', kind: 'factual', severity: 'high', issue: 'x' },
    ]);
    expect(plan).not.toBeNull();
    plan!.apply();
    expect(o.executive_summary).toBe('Giants appear worldwide [1]. Scholars disagree.');
    expect(o.key_findings.map((k) => k.finding)).toEqual(['A', 'C', 'D']);
    expect(Object.keys(o.how_cultures_describe as object)).toEqual(['Greek']);
  });

  it('refuses when an excerpt cannot be found or too few key findings would remain', () => {
    expect(planRemovals(out(), [{ path: 'executive_summary', kind: 'factual', severity: 'high', excerpt: 'not in text', issue: 'x' }])).toBeNull();
    expect(planRemovals(out(), [0, 1].map((n) => ({ path: `key_findings.${n}.finding`, kind: 'factual' as const, severity: 'high' as const, issue: 'x' })))).toBeNull();
  });
});

describe('planRemovals (internals)', () => {
  it('removes a per-tradition entry that still carries a pipeline method name', () => {
    const o = { how_cultures_describe: { 'U.S. intelligence history': 'They fail the Control Text Test.', Other: 'Fine.' } } as unknown as SynthesizedOutput;
    const plan = planRemovals(o, [{ path: 'how_cultures_describe.U.S. intelligence history', kind: 'artifact', severity: 'high', excerpt: 'Control Text Test', issue: 'x' }]);
    expect(plan).not.toBeNull();
    plan!.apply();
    expect(Object.keys(o.how_cultures_describe as object)).toEqual(['Other']);
  });
});
