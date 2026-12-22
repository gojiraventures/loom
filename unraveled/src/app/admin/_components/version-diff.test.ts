import { expect, it } from 'vitest';
import { compareSections, readSnapshot } from './version-diff';
it('unwraps section JSON while preserving unstructured excerpts', () => {
  expect(
    readSnapshot({
      sources: { content: { text: '{"sources":[{"index":3}]}' } },
      summary: { content: { text: 'Plain text' } },
    }),
  ).toEqual({ sources: [{ index: 3 }], summary: 'Plain text' });
});
it('identifies changed and missing sections independently of field order', () => {
  const left = { a: { x: 1, y: 2 }, b: 'old', c: [], convergence_score: 90 };
  const right = { a: { y: 2, x: 1 }, b: 'new', d: 'added' };
  expect(compareSections(left, right).map((r) => r.state)).toEqual([
    'Same',
    'Changed',
    'Only on left',
    'Only on right',
  ]);
});
