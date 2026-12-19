import { expect, it } from 'vitest';
import {
  decideEdgeDisposition,
  deriveEdgeConfidence,
  resolveEpistemicStatus,
  isDirectionalRelationship,
  AUTO_APPROVE_CONFIDENCE,
} from './edge-provenance';

it('never auto-approves a directional tie, even at high confidence', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: 1,
    involvesLivingPrivateIndividual: false,
    isDirectional: true,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('classifies relationship types as directional or symmetric', () => {
  expect(isDirectionalRelationship('collaborator')).toBe(false);
  expect(isDirectionalRelationship('associated')).toBe(false);
  expect(isDirectionalRelationship('family')).toBe(false);
  expect(isDirectionalRelationship('influenced')).toBe(true);
  expect(isDirectionalRelationship('mentor')).toBe(true);
  expect(isDirectionalRelationship('funded')).toBe(true);
  expect(isDirectionalRelationship('succeeded')).toBe(true);
});

it('derives confidence from countable tiered sources, not a model number', () => {
  expect(deriveEdgeConfidence([])).toBeNull();
  expect(deriveEdgeConfidence([{ url: 'a', credibility_tier: 3 }])).toBe(0.2);
  // two strong sources clear the auto-approve bar on their own
  expect(
    deriveEdgeConfidence([
      { url: 'a', credibility_tier: 1 },
      { url: 'b', credibility_tier: 1 },
    ]),
  ).toBe(1);
});

it('de-dupes sources by URL so one source cited repeatedly is one vote', () => {
  expect(
    deriveEdgeConfidence([
      { url: 'http://x', credibility_tier: 1 },
      { url: 'http://x', credibility_tier: 1 },
      { url: 'HTTP://X', credibility_tier: 1 },
    ]),
  ).toBe(0.5);
});

it('downgrades single-source "documented" to "suspected" (defamation floor)', () => {
  expect(resolveEpistemicStatus('documented', 1)).toBe('suspected');
  expect(resolveEpistemicStatus('documented', 2)).toBe('documented');
  expect(resolveEpistemicStatus('suspected', 5)).toBe('suspected');
  expect(resolveEpistemicStatus('disputed', 1)).toBe('disputed');
});

it('auto-approves a high-confidence documented edge', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: 0.95,
    involvesLivingPrivateIndividual: false,
    isDirectional: false,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('auto-approves a high-confidence SUSPECTED edge about a public figure (decision #2 + #3)', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'suspected',
    confidence: 0.9,
    involvesLivingPrivateIndividual: false,
    isDirectional: false,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('HARD STOP: never auto-approves a suspected tie naming a living private individual', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'suspected',
    confidence: 0.99,
    involvesLivingPrivateIndividual: true,
    isDirectional: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('HARD STOP also covers disputed ties for living private individuals', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'disputed',
    confidence: 0.99,
    involvesLivingPrivateIndividual: true,
    isDirectional: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('still auto-approves a high-confidence DOCUMENTED tie about a living private individual (not unproven)', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: 0.95,
    involvesLivingPrivateIndividual: true,
    isDirectional: false,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('queues a below-threshold edge for human review', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: AUTO_APPROVE_CONFIDENCE - 0.01,
    involvesLivingPrivateIndividual: false,
    isDirectional: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('queues an edge with no confidence score', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: null,
    involvesLivingPrivateIndividual: false,
    isDirectional: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});
