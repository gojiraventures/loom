/**
 * Launch a research session on the v2 job pipeline. Shared by Studio
 * (/api/research/v2) and the automatic research queue cron, so every article
 * goes through the same stages and the same safety checks:
 *
 *   agent_signal × N → agent_evaluation (may add expansion agents)
 *   → cross_validation (yield gate: stops if agents mostly declined)
 *   → convergence_analysis → adversarial_debate → synthesis_outline
 *   → 13 × synthesis_section → synthesis_assembly → editor_pass
 *   → quality_check rounds (fact-check, fix, re-check; publishing requires a pass)
 *
 * No approval gates: the pipeline runs end to end; the QA loop and the
 * publish gate are the safety net. Publishing itself stays a separate step.
 */
import { createSession } from '@/lib/research/storage/sessions';
import { createJobs } from '@/lib/research/storage/jobs';
import { assignRaci } from '@/lib/research/raci';
import { RESEARCH_AGENTS } from '@/lib/research/agents/definitions';
import type { SectionKey } from '@/lib/research/jobs/section-prompts';
import { QA_MAX_ROUNDS } from '@/lib/research/jobs/handlers/quality-check';
import { vetTopic, selectAgents } from '@/lib/research/vetting';

/** Thrown when vetting holds a topic (duplicate or out of scope); nothing was created. */
export class TopicHeldError extends Error {
  constructor(public reason: string, public duplicateOf: string | null) {
    super(`Held by topic vetting: ${reason}`);
  }
}

export const SECTION_KEYS: SectionKey[] = [
  'executive_summary',
  'key_findings',
  'traditions_analysis',
  'convergence_deep_dive',
  'advocate_case',
  'skeptic_case',
  'jaw_drop_layers',
  'faith_perspectives',
  'legendary_patterns',
  'circumstantial_convergence',
  'open_questions',
  'how_cultures_describe',
  'sources',
];

export interface LaunchParams {
  topic: string;
  title: string;
  research_questions: string[];
  description?: string;
  source_urls?: string;
  differentiation_context?: string;
  /** Skip duplicate/scope vetting (an admin explicitly overriding a hold). */
  skipVetting?: boolean;
}

export interface LaunchResult {
  session_id: string;
  agent_count: number;
  total_jobs: number;
}

export async function launchResearchSession(p: LaunchParams): Promise<LaunchResult> {
  const topic = p.topic.trim();
  const title = p.title.trim();
  const questions = p.research_questions.map(String);

  const contextParts: string[] = [];
  if (p.description?.trim()) contextParts.push(`TOPIC DESCRIPTION:\n${p.description.trim()}`);
  if (p.source_urls?.trim()) contextParts.push(`SUPPLEMENTARY SOURCES:\n${p.source_urls.trim()}`);
  // Freshness Gate: steer agents away from rehashing an existing article toward the approved fresh angle.
  if (p.differentiation_context?.trim()) {
    contextParts.push(`FRESHNESS DIRECTIVE — this topic overlaps existing published work. Do NOT rehash it. Pursue this distinct angle:\n${p.differentiation_context.trim()}`);
  }
  const additionalContext = contextParts.length > 0 ? contextParts.join('\n\n') : undefined;

  // Vet before spending anything: duplicates and topics the roster can't research are held.
  const vetInput = { topic, title, research_questions: questions, description: p.description };
  if (!p.skipVetting && !p.differentiation_context?.trim()) {
    const vet = await vetTopic(vetInput);
    if (vet.decision === 'hold') throw new TopicHeldError(vet.reason, vet.duplicate_of ?? null);
  }

  const session = await createSession({
    topic,
    title,
    research_questions: questions,
    description: p.description?.trim() || undefined,
    source_urls: p.source_urls?.trim() || undefined,
  });
  const sessionId = session.id;

  // RACI assignment — determines which agents run.
  // Tiered cap: responsible (up to 15), accountable (up to 5), hard cap 20 total.
  const raci = assignRaci(topic, questions, undefined, additionalContext);
  const responsibleAgents = RESEARCH_AGENTS.filter((a) => raci.responsible.includes(a.id)).slice(0, 15);
  const responsibleIds = new Set(responsibleAgents.map((a) => a.id));
  const accountableAgents = RESEARCH_AGENTS
    .filter((a) => raci.accountable.includes(a.id) && !responsibleIds.has(a.id))
    .slice(0, 5);
  const combined = [...responsibleAgents, ...accountableAgents].slice(0, 20);
  // Specialists chosen by judgement; the keyword roster is the fallback.
  const picked = await selectAgents(vetInput);
  const agentsToRun = picked
    ? RESEARCH_AGENTS.filter((a) => picked.includes(a.id))
    : combined.length >= 5 ? combined : RESEARCH_AGENTS.slice(0, Math.max(5, combined.length));

  const agentPriority = (agentId: string): number =>
    picked || raci.responsible.includes(agentId) ? 10 : raci.accountable.includes(agentId) ? 20 : 30;

  const base = { session_id: sessionId, topic };

  // ── Phase 1: agents ─────────────────────────────────────────────────────────
  const agentJobs = await createJobs(agentsToRun.map((agent) => ({
    ...base,
    job_type: 'agent_signal' as const,
    params: { agent_id: agent.id, topic, research_questions: questions, additional_context: additionalContext },
    priority: agentPriority(agent.id),
  })));

  // ── Phase 1b: evaluation (may queue expansion agents) ───────────────────────
  const [evalJob] = await createJobs([{
    ...base,
    job_type: 'agent_evaluation',
    params: { topic, research_questions: questions, initial_agent_ids: agentsToRun.map((a) => a.id), additional_context: additionalContext },
    priority: 38,
    run_after_job_ids: agentJobs.map((j) => j.id),
  }]);

  // ── Phases 2-5: validation, convergence, debate, outline ────────────────────
  const [crossValJob] = await createJobs([{ ...base, job_type: 'cross_validation', params: { topic, research_questions: questions }, priority: 40, run_after_job_ids: [evalJob.id] }]);
  const [convergenceJob] = await createJobs([{ ...base, job_type: 'convergence_analysis', params: { topic }, priority: 50, run_after_job_ids: [crossValJob.id] }]);
  const [debateJob] = await createJobs([{ ...base, job_type: 'adversarial_debate', params: { topic }, priority: 60, run_after_job_ids: [convergenceJob.id] }]);
  const [outlineJob] = await createJobs([{ ...base, job_type: 'synthesis_outline', params: { topic, title }, priority: 70, run_after_job_ids: [debateJob.id] }]);

  // ── Phase 6: sections ───────────────────────────────────────────────────────
  const sectionJobs = await createJobs(SECTION_KEYS.map((section_key) => ({
    ...base,
    job_type: 'synthesis_section' as const,
    params: { section_key, outline_job_id: outlineJob.id },
    priority: 80,
    run_after_job_ids: [outlineJob.id],
  })));

  // ── Phases 7-9: assembly, editor, QA ────────────────────────────────────────
  const [assemblyJob] = await createJobs([{ ...base, job_type: 'synthesis_assembly', params: { topic, title }, priority: 90, run_after_job_ids: sectionJobs.map((j) => j.id) }]);
  const [editorJob] = await createJobs([{ ...base, job_type: 'editor_pass', params: { topic, title }, priority: 100, run_after_job_ids: [assemblyJob.id] }]);
  await createJobs([{ ...base, job_type: 'quality_check', params: { topic, round: 1, max_rounds: QA_MAX_ROUNDS }, priority: 110, run_after_job_ids: [editorJob.id] }]);

  return {
    session_id: sessionId,
    agent_count: agentsToRun.length,
    total_jobs: agentJobs.length + 6 + sectionJobs.length + 3,
  };
}
