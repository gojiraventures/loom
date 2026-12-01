import { getFindingsBySession } from '@/lib/research/storage/findings';
import { buildCrossValidationPlan } from '@/lib/research/pipeline';
import { runAllCrossValidation } from '@/lib/research/agents/cross-validator';
import type { ResearchJob } from '@/lib/research/storage/jobs';
import { assessResearchYield } from '@/lib/research/scope-gate';

export interface CrossValidationPayload {
  topic: string;
  research_questions: string[];
}

export async function handleCrossValidation(job: ResearchJob): Promise<Record<string, unknown>> {
  const { topic, research_questions } = job.params as unknown as CrossValidationPayload;

  const findings = await getFindingsBySession(job.session_id);
  if (findings.length === 0) throw new Error('No findings available for cross-validation');

  // Stop before any synthesis if the agents mostly declined the topic.
  const researchYield = assessResearchYield(findings);
  if (!researchYield.ok) throw new Error(researchYield.reason!);

  const crossValPlan = buildCrossValidationPlan(job.session_id, topic, research_questions, findings);
  const reviewerIds = [...new Set(crossValPlan.map((p) => p.reviewerAgentId))];
  const results = await runAllCrossValidation(job.session_id, topic, findings, reviewerIds);
  const stored = results.reduce((n, r) => n + r.validations.length, 0);
  const errors = results.filter((r) => r.error).map((r) => `${r.reviewerAgentId}: ${r.error}`);
  if (errors.length) console.warn(`[cross-validation] ${errors.length} reviewer(s) failed:`, errors.slice(0, 5));
  // Reviews are the pipeline's skeptic layer; a run with none must not proceed silently
  if (stored === 0) throw new Error(`Cross-validation produced no reviews (${errors.length} reviewer errors: ${errors.slice(0, 3).join(' | ')})`);

  return { planned: crossValPlan.length, reviewer_count: reviewerIds.length, validations_stored: stored, reviewer_errors: errors.length };
}
