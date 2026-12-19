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

/**
 * Derive an edge's confidence from COUNTABLE evidence — the number of distinct
 * sources and their credibility tiers (1 best … 5 weakest). This is the
 * CLAUDE.md "CONFIDENCE NUMBERS" rule made concrete: the number comes from
 * counting real sources, never from a model's self-reported certainty.
 *
 * Distinct sources (by URL; untyped/null-URL sources each count once) are
 * weighted by tier and summed, capped at 1.0. Two strong (tier-1) sources clear
 * the auto-approve bar on their own; a single mid-tier source does not. Returns
 * null when there are no sources — "not measurable", which the disposition
 * treats as queue-for-review, never as a measured-low pass.
 */
const TIER_WEIGHT: Record<number, number> = { 1: 0.5, 2: 0.35, 3: 0.2, 4: 0.1, 5: 0.05 };

export function deriveEdgeConfidence(
  sources: { url?: string | null; credibility_tier: number }[],
): number | null {
  if (!sources.length) return null;
  const seen = new Set<string>();
  let sum = 0;
  let counted = 0;
  for (const s of sources) {
    // De-dupe by URL so one source cited five times isn't five votes; sources
    // without a URL can't be de-duped, so each counts on its own.
    const key = s.url && s.url.trim() ? s.url.trim().toLowerCase() : `__nourl_${counted}`;
    if (seen.has(key)) continue;
    seen.add(key);
    counted++;
    sum += TIER_WEIGHT[s.credibility_tier] ?? 0;
  }
  return Math.min(1, Math.round(sum * 100) / 100);
}

/**
 * A single source can report an allegation; it cannot establish a fact. So an
 * edge the model proposes as `documented` is downgraded to `suspected` unless at
 * least two distinct sources back it. `suspected`/`disputed` are never upgraded
 * here. This is a defamation-safety floor, independent of the confidence score.
 */
export function resolveEpistemicStatus(
  proposed: EpistemicStatus,
  distinctSourceCount: number,
): EpistemicStatus {
  if (proposed === 'documented' && distinctSourceCount < 2) return 'suspected';
  return proposed;
}

/**
 * Relationship types whose meaning does NOT depend on which endpoint is subject
 * vs object — "A collaborated with B" reads the same as "B collaborated with A".
 * Everything else is directional (A *influenced* / *mentored* / *funded* B), and
 * the extractor sometimes flips subject/object on those. Only symmetric types
 * are eligible for auto-approve; directional ties always get a human to confirm
 * the direction before they can go public. Spans all three vocabularies.
 */
export const SYMMETRIC_RELATIONSHIP_TYPES = new Set<string>([
  'colleague', 'collaborator', 'debated', 'associated', 'family', 'co_appeared',
  'collaborated', 'competed', 'affiliated',
]);

export function isDirectionalRelationship(relationshipType: string): boolean {
  return !SYMMETRIC_RELATIONSHIP_TYPES.has(relationshipType);
}

export interface EdgeDispositionInput {
  epistemic_status: EpistemicStatus;
  confidence: number | null;
  /**
   * True when either endpoint is a living private individual (died_date null AND
   * not a public figure). The caller computes this from the entity records,
   * because only the caller has them. This is the single defamation hard stop.
   */
  involvesLivingPrivateIndividual: boolean;
  /**
   * True when the relationship type is directional (its meaning depends on
   * subject/object order). Directional ties never auto-approve — a human
   * confirms the direction first. See SYMMETRIC_RELATIONSHIP_TYPES.
   */
  isDirectional: boolean;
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
  const { epistemic_status, confidence, involvesLivingPrivateIndividual, isDirectional } = input;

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

  // Directional types (A influenced/mentored/funded B) can't auto-approve — the
  // extractor sometimes flips subject/object, so a human confirms direction.
  if (isDirectional) {
    return {
      review_state: 'proposed',
      auto_approved: false,
      reason: 'Queued: directional relationship — direction needs human confirmation.',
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
