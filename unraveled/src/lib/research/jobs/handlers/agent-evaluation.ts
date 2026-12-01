/**
 * agent_evaluation job handler
 *
 * Runs after the initial agent wave. Reads what the findings actually surfaced,
 * re-scores the unused agent pool against that content, and queues any agents
 * whose expertise is now clearly relevant.
 *
 * Also appends the new agent job IDs to cross_validation's dependency list so
 * cross-validation waits for the second wave before running.
 */
import { createServerSupabaseClient } from '@/lib/supabase';
import { getFindingsBySession } from '@/lib/research/storage/findings';
import { createJobs, appendJobDeps } from '@/lib/research/storage/jobs';
import { RESEARCH_AGENTS } from '@/lib/research/agents/definitions';
import type { ResearchJob } from '@/lib/research/storage/jobs';

export interface AgentEvaluationPayload {
  topic: string;
  research_questions: string[];
  initial_agent_ids: string[];  // agents already run — don't re-queue
  additional_context?: string;  // description / sources / freshness directive, passed on to expansion agents
}

const MAX_EXPANSION_AGENTS = 5;

function wordsOf(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
}

// Score an agent against the findings by whole-word overlap with its expertise.
// Each word counts once (primary 2, secondary 1), and words from the topic and
// research questions are ignored — every finding contains those, so they said
// nothing about whether this agent's domain actually surfaced.
function scoreAgentAgainstText(agentId: string, corpus: Set<string>, ignore: Set<string>): number {
  const agent = RESEARCH_AGENTS.find((a) => a.id === agentId);
  if (!agent) return 0;

  const primary = new Set(agent.primaryExpertise.flatMap(wordsOf));
  const secondary = new Set(agent.secondaryExpertise.flatMap(wordsOf).filter((w) => !primary.has(w)));
  let score = 0;
  for (const w of primary) if (!ignore.has(w) && corpus.has(w)) score += 2;
  for (const w of secondary) if (!ignore.has(w) && corpus.has(w)) score += 1;
  return score;
}

export async function handleAgentEvaluation(job: ResearchJob): Promise<Record<string, unknown>> {
  const { topic, research_questions, initial_agent_ids, additional_context } =
    job.params as unknown as AgentEvaluationPayload;

  // Get all findings written so far
  const findings = await getFindingsBySession(job.session_id);
  if (findings.length === 0) {
    return { expansion_agents: [], reason: 'No findings to evaluate against' };
  }

  // Build a word set from the findings
  const corpus = new Set(wordsOf(findings
    .map((f) => [
      f.claim_text,
      f.traditions.join(' '),
      f.geographic_scope.join(' '),
      f.raw_excerpts.join(' '),
    ].join(' '))
    .join('\n')));
  const ignore = new Set(wordsOf([topic, ...research_questions].join(' ')));

  // Score all agents that weren't in the initial wave
  const initialSet = new Set(initial_agent_ids);
  const candidates = RESEARCH_AGENTS
    .filter((a) => !initialSet.has(a.id))
    .map((a) => ({ agent: a, score: scoreAgentAgainstText(a.id, corpus, ignore) }))
    .filter((c) => c.score >= 6)  // Only activate if findings clearly surface their domain
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_EXPANSION_AGENTS);

  if (candidates.length === 0) {
    return { expansion_agents: [], reason: 'No additional agents warranted by findings' };
  }

  // Create agent_signal jobs for the expansion agents
  const expansionJobs = await createJobs(
    candidates.map((c) => ({
      session_id: job.session_id,
      topic,
      job_type: 'agent_signal' as const,
      params: {
        agent_id: c.agent.id,
        topic,
        research_questions,
        additional_context,
      },
      priority: 35,  // Between initial agents (10-30) and cross_validation (40)
      run_after_job_ids: [job.id],  // Wait for agent_evaluation to complete first
    })),
  );

  // Find the cross_validation job for this session and add the new agents as deps
  if (expansionJobs.length > 0) {
    const supabase = createServerSupabaseClient();
    const { data: crossValJob } = await supabase
      .from('research_jobs')
      .select('id')
      .eq('session_id', job.session_id)
      .eq('job_type', 'cross_validation')
      .single();

    if (crossValJob?.id) {
      await appendJobDeps(crossValJob.id, expansionJobs.map((j) => j.id));
      console.log(
        `[agent-eval] Added ${expansionJobs.length} expansion agents as deps to cross_validation ${crossValJob.id}`,
      );
    }
  }

  return {
    expansion_agents: candidates.map((c) => ({ id: c.agent.id, score: c.score })),
    expansion_job_ids: expansionJobs.map((j) => j.id),
    findings_analyzed: findings.length,
  };
}
