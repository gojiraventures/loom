/** R130 5: what Mike sees first: a short summary. Sign-offs left (rare) come first; then what changed, what was cut,
 * what the gate fixed, and what it noted as small, each with why. */
import { describe, expect, it } from 'vitest';
import { releaseSummary } from './release-summary';

const change = (after: string | null) => ({ kind: 'text' as const, path: 'p', where: 'Somewhere', before: 'old', after });
const run = { verdict: 'improves', fixed: [{}, {}], new_failures: [], still_open: [{}], soft_fails: [] as { claim: string }[],
  noted: [{ check: 'overstated', where: 'Case for', why: 'rounding only', reason: 'r' }, { check: 'check_could_not_run', where: 'Mallowan', why: 'read in full by the reviewer on 2026-12-29, pages 69–70: the source supports it', reason: 'r' }] };

describe('the release summary (R130 5)', () => {
  it('says what changed, what was cut or hidden, what was fixed, and what was noted with why', () => {
    const s = releaseSummary(run, [change('new'), change('newer'), change(null)]);
    expect(s.signoffs).toEqual([]);
    expect(s.lines).toEqual([
      '3 changes readers will see; 1 of them cut or hidden.',
      'The gate fixed 2 problems and found no new ones. 1 older problem is still open (not part of this change).',
      'Noted as small, not blocking (2):',
    ]);
    expect(s.noted).toEqual(['Case for: rounding only', 'Mallowan: read in full by the reviewer on 2026-12-29, pages 69–70: the source supports it']);
  });
  it('sign-offs left come first', () => {
    const s = releaseSummary({ ...run, soft_fails: [{ claim: 'A sentence whose source could not be read.' }] }, [change('x')]);
    expect(s.signoffs).toEqual(['A sentence whose source could not be read.']);
  });
  it('a run with no noted column (before migration 023) shows none', () => {
    expect(releaseSummary({ ...run, noted: undefined }, []).noted).toEqual([]);
  });
});
