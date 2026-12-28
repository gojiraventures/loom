/**
 * quality_check job: one QA round (fact-check, contradiction check, hard
 * checks, fixes) on the session's dossier. Rounds chain as separate jobs so
 * each fits the cloud function time limit; the last round may remove claims
 * that keep failing, or the article fails QA. Publishing requires a pass.
 * A failure on a live article is reported for Mike's review; it never unpublishes.
 */
import { runQaRound } from '@/lib/research/qa/dossier-qa';
import { createJobs } from '@/lib/research/storage/jobs';
import { logSessionError } from '@/lib/research/storage/sessions';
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

  // A failed check never takes a report offline by itself (Mike, 28 Dec): only Mike takes a live
  // report down, from his own account. The failure is recorded for his review; the report is left as it was.
  const needsReview = result.done && !result.passed && !result.inconclusive;
  if (needsReview) {
    const blockers = result.remaining.filter((i) => i.severity === 'high').slice(0, 3).map((i) => `${i.path}: ${i.issue}`).join(' | ');
    await logSessionError(job.session_id, `Needs Mike's review: "${topic}" failed its quality check and was left live as it was. ${blockers}`.slice(0, 1000)).catch(() => null);
  }

  if (result.inconclusive) {
    const reason = result.remaining.filter((i) => i.path === '@checks').map((i) => i.issue).join(' | ');
    await logSessionError(job.session_id, `Quality check for "${topic}" could not run, no verdict (article left as it was): ${reason}`.slice(0, 1000)).catch(() => null);
  }

  return {
    round,
    unpublished: false,
    needs_review: needsReview,
    inconclusive: Boolean(result.inconclusive),
    passed: result.passed,
    done: result.done,
    blocking: result.remaining.filter((i) => i.severity === 'high').length,
    log: result.log,
  };
}
