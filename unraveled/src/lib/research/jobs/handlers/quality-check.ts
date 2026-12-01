/**
 * quality_check job: one QA round (fact-check, contradiction check, hard
 * checks, fixes) on the session's dossier. Rounds chain as separate jobs so
 * each fits the cloud function time limit; the last round may remove claims
 * that keep failing, or the article fails QA. Publishing requires a pass.
 */
import { runQaRound } from '@/lib/research/qa/dossier-qa';
import { createJobs } from '@/lib/research/storage/jobs';
import type { ResearchJob } from '@/lib/research/storage/jobs';

export const QA_MAX_ROUNDS = 6;

export interface QualityCheckPayload {
  topic: string;
  round?: number;
  max_rounds?: number;
}

export async function handleQualityCheck(job: ResearchJob): Promise<Record<string, unknown>> {
  const { topic, round = 1, max_rounds = QA_MAX_ROUNDS } = job.params as unknown as QualityCheckPayload;
  const result = await runQaRound(topic, round, max_rounds);

  if (!result.done) {
    await createJobs([{
      session_id: job.session_id,
      topic,
      job_type: 'quality_check',
      params: { topic, round: round + 1, max_rounds },
      priority: 110,
      run_after_job_ids: [job.id],
    }]);
  }

  return {
    round,
    passed: result.passed,
    done: result.done,
    blocking: result.remaining.filter((i) => i.severity === 'high').length,
    log: result.log,
  };
}
