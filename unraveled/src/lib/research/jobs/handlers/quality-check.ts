/**
 * quality_check job: one QA round (fact-check, contradiction check, hard
 * checks, fixes) on the session's dossier. Rounds chain as separate jobs so
 * each fits the cloud function time limit; the last round may remove claims
 * that keep failing, or the article fails QA. Publishing requires a pass.
 */
import { runQaRound } from '@/lib/research/qa/dossier-qa';
import { createJobs } from '@/lib/research/storage/jobs';
import { createServerSupabaseClient } from '@/lib/supabase';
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

  // A live article that fails the loop comes down until it's fixed; Studio shows why.
  let unpublished = false;
  if (result.done && !result.passed && !result.inconclusive) {
    const supabase = createServerSupabaseClient();
    const { data } = await supabase.from('topic_dossiers').update({ published: false }).eq('topic', topic).eq('published', true).select('topic');
    unpublished = Boolean(data?.length);
    if (unpublished) {
      const blockers = result.remaining.filter((i) => i.severity === 'high').slice(0, 3).map((i) => `${i.path}: ${i.issue}`).join(' | ');
      await logSessionError(job.session_id, `Taken offline: "${topic}" failed its quality check. ${blockers}`).catch(() => null);
    }
  }

  if (result.inconclusive) {
    const reason = result.remaining.filter((i) => i.path === '@checks').map((i) => i.issue).join(' | ');
    await logSessionError(job.session_id, `Quality check for "${topic}" could not run, no verdict (article left as it was): ${reason}`.slice(0, 1000)).catch(() => null);
  }

  return {
    round,
    unpublished,
    inconclusive: Boolean(result.inconclusive),
    passed: result.passed,
    done: result.done,
    blocking: result.remaining.filter((i) => i.severity === 'high').length,
    log: result.log,
  };
}
