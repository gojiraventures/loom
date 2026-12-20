import { expect, it } from 'vitest';
import {
  decideEdgeDisposition,
  deriveEdgeConfidence,
  resolveEpistemicStatus,
  isDirectionalRelationship,
} from './edge-provenance';

// ── Disposition: verification is the auto-approve gate ───────────────────────

it('auto-approves a verified edge', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    involvesLivingPrivateIndividual: false,
    verified: true,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('auto-approves a verified SUSPECTED tie about a public/historical figure', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'suspected',
    involvesLivingPrivateIndividual: false,
    verified: true,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('queues an unverified edge', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    involvesLivingPrivateIndividual: false,
    verified: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('HARD STOP: queues a suspected tie about a living private individual even when verified', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'suspected',
    involvesLivingPrivateIndividual: true,
    verified: true,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('HARD STOP also covers disputed ties for living private individuals', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'disputed',
    involvesLivingPrivateIndividual: true,
    verified: true,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('still auto-approves a verified DOCUMENTED tie about a living private individual (not unproven)', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    involvesLivingPrivateIndividual: true,
    verified: true,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

// ── Confidence derivation (metadata, from countable evidence) ────────────────

it('derives confidence from countable tiered sources, not a model number', () => {
  expect(deriveEdgeConfidence([])).toBeNull();
  expect(deriveEdgeConfidence([{ url: 'a', credibility_tier: 3 }])).toBe(0.2);
  expect(deriveEdgeConfidence([
    { url: 'a', credibility_tier: 1 },
    { url: 'b', credibility_tier: 1 },
  ])).toBe(1);
});

it('de-dupes sources by URL so one source cited repeatedly is one vote', () => {
  expect(deriveEdgeConfidence([
    { url: 'http://x', credibility_tier: 1 },
    { url: 'http://x', credibility_tier: 1 },
    { url: 'HTTP://X', credibility_tier: 1 },
  ])).toBe(0.5);
});

it('downgrades single-source "documented" to "suspected" (defamation floor)', () => {
  expect(resolveEpistemicStatus('documented', 1)).toBe('suspected');
  expect(resolveEpistemicStatus('documented', 2)).toBe('documented');
  expect(resolveEpistemicStatus('suspected', 5)).toBe('suspected');
  expect(resolveEpistemicStatus('disputed', 1)).toBe('disputed');
});

it('classifies relationship types as directional or symmetric', () => {
  expect(isDirectionalRelationship('collaborator')).toBe(false);
  expect(isDirectionalRelationship('associated')).toBe(false);
  expect(isDirectionalRelationship('influenced')).toBe(true);
  expect(isDirectionalRelationship('mentor')).toBe(true);
});
