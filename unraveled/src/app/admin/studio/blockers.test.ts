import { it, expect } from 'vitest';
import { blockers } from './blockers';
const job = { job_type: 'synthesis_section', status: 'pending' };
it('distinguishes sections in both database and studio projections', () => {
  expect(
    blockers([
      { ...job, param_section: 'a' },
      { ...job, params: { section_key: 'b' } },
      { ...job, section_key: 'a' },
    ]).overlap,
  ).toBe(1);
});
it('counts a shared root once and ignores historical failures', () => {
  const result = blockers([
    { ...job, id: 'old', status: 'failed' },
    { ...job, id: 'x', status: 'failed', last_error: 'Perplexity error 401 exceeded quota' },
    { ...job, id: 'y', run_after_job_ids: ['x'] },
    { ...job, id: 'z', run_after_job_ids: ['y', 'x'] },
  ]);
  expect(result).toMatchObject({ affected: 2, failures: 1 });
  expect(result.summary).toContain('quota');
});
it('stops at completed nodes and handles cycles', () => {
  expect(
    blockers([
      { ...job, id: 'x', status: 'awaiting_approval' },
      { ...job, id: 'y', status: 'complete', run_after_job_ids: ['x'] },
      { ...job, id: 'z', run_after_job_ids: ['y', 'z'] },
      { ...job, id: 'a', run_after_job_ids: ['x'] },
    ]),
  ).toMatchObject({ affected: 1, approvals: 1 });
});
