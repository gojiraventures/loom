import { createHash } from 'node:crypto';

// Approval metadata and write timestamps change on each decision.
// The revision covers the stored package and its actual QA verdict.
export function articleRevision(row: Record<string, unknown>) {
  const { updated_at, editorial_review, ...content } = row;
  void updated_at;
  const review = { ...(editorial_review as Record<string, unknown> | null) };
  delete review.operator;
  delete review.decisions;
  return createHash('sha256')
    .update(JSON.stringify([content, review]))
    .digest('hex');
}
