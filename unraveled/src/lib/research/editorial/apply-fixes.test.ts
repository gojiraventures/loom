import { expect, it } from 'vitest';
import { applyTriagedFixes, type TriageVerdictRow } from './apply-fixes';

function synth() {
  return {
    executive_summary: 'Shepard was the first American into space aboard Mercury-Redstone.',
    advocate_case: 'The program ran through the 1950s with mixed results.',
    how_cultures_describe: { Yolŋu: 'A tradition that includes naming every visible star.' },
    key_findings: [{ finding: 'More than 1,600 specialists arrived in 1945.' }],
  } as Record<string, unknown>;
}

it('splices apply + revise fixes at nested, array, and object paths', () => {
  const s = synth();
  const er = { status: 'passed', flags: [
    { id: 'a', status: 'pending' }, { id: 'b', status: 'pending' },
    { id: 'c', status: 'pending' }, { id: 'd', status: 'pending' },
  ] };
  const verdicts: TriageVerdictRow[] = [
    { id: 'a', section: 'executive_summary', verdict: 'apply', excerpt: 'first American into space', triaged_fix: 'first American on a suborbital spaceflight' },
    { id: 'b', section: 'advocate_case', verdict: 'revise', excerpt: 'through the 1950s', triaged_fix: 'from 1958 to 1961' },
    { id: 'c', section: 'how_cultures_describe.Yolŋu', verdict: 'apply', excerpt: 'naming every visible star', triaged_fix: 'extensive star knowledge' },
    { id: 'd', section: 'key_findings.0.finding', verdict: 'apply', excerpt: 'More than 1,600 specialists', triaged_fix: 'More than 1,600 specialists (Paperclip and related programs)' },
  ];
  const r = applyTriagedFixes(s, er, verdicts);

  expect(r.applied.sort()).toEqual(['a', 'b', 'c', 'd']);
  expect(r.unmatched).toEqual([]);
  expect(s.executive_summary).toContain('suborbital spaceflight');
  expect(s.advocate_case).toContain('from 1958 to 1961');
  expect((s.how_cultures_describe as any).Yolŋu).toContain('extensive star knowledge');
  expect((s.key_findings as any)[0].finding).toContain('and related programs');
  // flags marked resolved, top-level status untouched
  expect(er.flags.every((f) => f.status === 'resolved')).toBe(true);
  expect(er.status).toBe('passed');
});

it('FAIL CLOSED: an excerpt that no longer exists is left untouched and reported', () => {
  const s = synth();
  const before = s.executive_summary;
  const er = { status: 'passed', flags: [{ id: 'x', status: 'pending' }] };
  const r = applyTriagedFixes(s, er, [
    { id: 'x', section: 'executive_summary', verdict: 'apply', excerpt: 'text that was rewritten away', triaged_fix: 'anything' },
  ]);
  expect(r.applied).toEqual([]);
  expect(r.unmatched.length).toBe(1);
  expect(s.executive_summary).toBe(before); // unchanged
  expect(er.flags[0].status).toBe('pending'); // not touched
});

it('reject verdicts are dismissed, never spliced', () => {
  const s = synth();
  const before = s.advocate_case;
  const er = { status: 'passed', flags: [{ id: 'r', status: 'pending' }] };
  const r = applyTriagedFixes(s, er, [
    { id: 'r', section: 'advocate_case', verdict: 'reject', excerpt: 'through the 1950s', triaged_fix: null },
  ]);
  expect(r.dismissed).toEqual(['r']);
  expect(s.advocate_case).toBe(before);
  expect(er.flags[0].status).toBe('dismissed');
});

it('matches excerpts whitespace-tolerantly', () => {
  const s = { executive_summary: 'Shepard was the  first   American\ninto space here.' } as Record<string, unknown>;
  const er = { status: 'passed', flags: [{ id: 'w', status: 'pending' }] };
  const r = applyTriagedFixes(s, er, [
    { id: 'w', section: 'executive_summary', verdict: 'apply', excerpt: 'first American into space', triaged_fix: 'first American aloft' },
  ]);
  expect(r.applied).toEqual(['w']);
  expect(s.executive_summary).toContain('first American aloft');
});

it('refuses a "fix" that is an instruction, not replacement text (Dec 22: pasted into 4 live reports)', () => {
  const s = synth();
  const before = s.advocate_case;
  const er = { flags: [{ id: 'qa18', status: 'pending' }, { id: 'qa19', status: 'pending' }] };
  const r = applyTriagedFixes(s, er, [
    { id: 'qa18', section: 'advocate_case', verdict: 'apply', excerpt: 'through the 1950s', triaged_fix: 'Correct reference [12] to Klaus Zechiel-Eckes (2001), Francia 28(1), 37-90.' },
    { id: 'qa19', section: 'advocate_case', verdict: 'apply', excerpt: 'mixed results', triaged_fix: 'Delete the iconography clause and end the sentence after "Henok."' },
  ]);
  expect(r.applied).toEqual([]);
  expect(r.unmatched.join(' ')).toMatch(/instruction/);
  expect(s.advocate_case).toBe(before);
  expect(er.flags.every((f) => f.status === 'pending')).toBe(true);
});
