import { expect, it } from 'vitest';
import { decideEdgeDisposition, AUTO_APPROVE_CONFIDENCE } from './edge-provenance';

it('auto-approves a high-confidence documented edge', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: 0.95,
    involvesLivingPrivateIndividual: false,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('auto-approves a high-confidence SUSPECTED edge about a public figure (decision #2 + #3)', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'suspected',
    confidence: 0.9,
    involvesLivingPrivateIndividual: false,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('HARD STOP: never auto-approves a suspected tie naming a living private individual', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'suspected',
    confidence: 0.99,
    involvesLivingPrivateIndividual: true,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('HARD STOP also covers disputed ties for living private individuals', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'disputed',
    confidence: 0.99,
    involvesLivingPrivateIndividual: true,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('still auto-approves a high-confidence DOCUMENTED tie about a living private individual (not unproven)', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: 0.95,
    involvesLivingPrivateIndividual: true,
  });
  expect(d.review_state).toBe('approved');
  expect(d.auto_approved).toBe(true);
});

it('queues a below-threshold edge for human review', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: AUTO_APPROVE_CONFIDENCE - 0.01,
    involvesLivingPrivateIndividual: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});

it('queues an edge with no confidence score', () => {
  const d = decideEdgeDisposition({
    epistemic_status: 'documented',
    confidence: null,
    involvesLivingPrivateIndividual: false,
  });
  expect(d.review_state).toBe('proposed');
  expect(d.auto_approved).toBe(false);
});
