/**
 * Knowledge-graph edge provenance — the one place the edge vocabulary and the
 * auto-approve policy are defined. Imported by the pipeline (which proposes
 * edges) and the admin workspace (which reviews them), so the rules never drift
 * between the two.
 *
 * Two independent axes (see the spec, §"The two axes"):
 *   - epistemic_status: is the tie established fact, an allegation, or disputed?
 *   - confidence:       how sure are we the evidence supports the edge as stated?
 * A high-confidence SUSPECTED edge is coherent: we're sure a source *alleges*
 * the tie, but it's still an allegation.
 */

/** Is the relationship established, merely alleged, or do sources conflict? */
export type EpistemicStatus = 'documented' | 'suspected' | 'disputed';

/** Has a human (or the auto path) disposed of the proposed edge yet? */
export type EdgeReviewState = 'proposed' | 'approved' | 'rejected';

/** One piece of support for an edge. */
export interface EdgeEvidence {
  /** agent_findings row this came from, if any. */
  finding_id: string | null;
  /** A real, resolvable source. Never fabricated (see CLAUDE.md). */
  source_url: string | null;
  /** The quoted text that supports the edge. */
  quote: string;
}

/** The provenance columns added to every relationship edge (migration 009). */
export interface EdgeProvenance {
  evidence: EdgeEvidence[];
  epistemic_status: EpistemicStatus;
  /**
   * 0..1, or null for legacy hand-authored edges (never measured).
   * HARD CONSTRAINT (CLAUDE.md "CONFIDENCE NUMBERS"): this must be DERIVED from
   * countable evidence — the number of independent corroborating sources and
   * their evidence tiers (1–5) — NOT a model-generated percentage. Phase 2 must
   * compute it from the `evidence` array, never ask a model for it.
   */
  confidence: number | null;
  review_state: EdgeReviewState;
  /** True when the auto-approve path (not a human) approved it. */
  auto_approved: boolean;
  /** Research session/run id that proposed it; null = human-authored. */
  proposed_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
}

/**
 * Minimum confidence for the auto-approve path. Tunable. Decision (2026-12-19):
 * auto-approve is ON now rather than earned over a calibration period, so this
 * threshold is the main dial if the score turns out noisy — raise it to send
 * more edges to human review.
 */
export const AUTO_APPROVE_CONFIDENCE = 0.85;

export interface EdgeDispositionInput {
  epistemic_status: EpistemicStatus;
  confidence: number | null;
  /**
   * True when either endpoint is a living private individual (died_date null AND
   * not a public figure). The caller computes this from the entity records,
   * because only the caller has them. This is the single defamation hard stop.
   */
  involvesLivingPrivateIndividual: boolean;
}

export interface EdgeDisposition {
  review_state: EdgeReviewState;
  auto_approved: boolean;
  /** Why it landed where it did — surfaced in the review UI / audit lane. */
  reason: string;
}

/**
 * Decide what happens to a freshly proposed pipeline edge, per the locked
 * decisions (2026-12-19):
 *   #2 suspected/disputed ties may be shown publicly (labeled + sourced)
 *   #3 high-confidence edges auto-approve now (no human pre-gate)
 *   + guardrail: a suspected/disputed tie naming a living private individual
 *     NEVER auto-publishes — it always queues for a human.
 *
 * Pure and deterministic so it can be unit-tested and reasoned about in one
 * place. Human-authored edges don't go through here (they're already approved).
 */
export function decideEdgeDisposition(input: EdgeDispositionInput): EdgeDisposition {
  const { epistemic_status, confidence, involvesLivingPrivateIndividual } = input;

  // HARD STOP: the one real legal liability. An unproven tie that names a
  // living private individual must get human eyes before it can go public.
  if (
    involvesLivingPrivateIndividual &&
    (epistemic_status === 'suspected' || epistemic_status === 'disputed')
  ) {
    return {
      review_state: 'proposed',
      auto_approved: false,
      reason: 'Queued: unconfirmed tie naming a living private individual (defamation hard stop).',
    };
  }

  if (confidence !== null && confidence >= AUTO_APPROVE_CONFIDENCE) {
    return {
      review_state: 'approved',
      auto_approved: true,
      reason: `Auto-approved: confidence ${confidence.toFixed(2)} ≥ ${AUTO_APPROVE_CONFIDENCE}.`,
    };
  }

  return {
    review_state: 'proposed',
    auto_approved: false,
    reason:
      confidence === null
        ? 'Queued: no confidence score.'
        : `Queued: confidence ${confidence.toFixed(2)} < ${AUTO_APPROVE_CONFIDENCE}.`,
  };
}
