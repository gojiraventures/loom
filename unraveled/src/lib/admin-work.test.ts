import { expect, it } from 'vitest';
import { canDecide, citationState, queues, isQueue, workUrl } from './admin-work';
import { articleRevision } from './article-revision';

it('keeps each inbox total paired with its own paged destination', () => {
  const links = Object.keys(queues)
    .filter(isQueue)
    .map((k) => workUrl(k, 2));
  expect(new Set(links).size).toBe(14);
  expect(links.every((l) => l.endsWith('page=2'))).toBe(true);
  expect(isQueue('constructor')).toBe(false);
});
it('does not equate source retrieval or legacy review with resolution', () => {
  expect(citationState({ resolution_status: 'resolved' })).toBe('needs claim review');
  expect(citationState({ resolution_status: 'failed' })).toBe('check-unavailable');
  expect(citationState({ reviewed: 'true' })).toContain('legacy');
});
it('requires submission, notes for changes and a passed check for approval', () => {
  expect(canDecide('draft', 'approved', '', true)).toBe(false);
  expect(canDecide('draft', 'in_review', '', false)).toBe(true);
  expect(canDecide('in_review', 'changes_needed', ' ', true)).toBe(false);
  expect(canDecide('in_review', 'changes_needed', 'Missing evidence', false)).toBe(true);
  expect(canDecide('changes_needed', 'in_review', '', true)).toBe(true);
  expect(canDecide('in_review', 'approved', '', false)).toBe(false);
  expect(canDecide('in_review', 'approved', '', true)).toBe(true);
});
it('invalidates approvals on content and QA changes but not the decision itself', () => {
  const row = { title: 'A', editorial_review: { status: 'passed' } };
  const revision = articleRevision(row);
  expect(
    articleRevision({
      ...row,
      updated_at: 'now',
      editorial_review: { ...row.editorial_review, operator: { revision }, decisions: [] },
    }),
  ).toBe(revision);
  expect(articleRevision({ ...row, title: 'B' })).not.toBe(revision);
  expect(articleRevision({ ...row, editorial_review: { status: 'running' } })).not.toBe(revision);
});
