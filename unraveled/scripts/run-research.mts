/**
 * Run one research project end to end on this machine with the current
 * pipeline code, then the QA loop. Mirrors /api/research/v2 (agent roster,
 * phases, params) but executes every job here, pre-claimed so the production
 * cron (which may run older code) never picks them up.
 *
 *   npx tsx --env-file=.env.local scripts/run-research.mts <research_backlog id | topic>
 *   ... --resume <session id>   (skip agents; continue from cross-validation)
 *
 * The article is left as a draft; publishing is a human decision.
 */
import { createServerSupabaseClient } from '../src/lib/supabase';
import { createSession } from '../src/lib/research/storage/sessions';
import { assignRaci } from '../src/lib/research/raci';
import { RESEARCH_AGENTS } from '../src/lib/research/agents/definitions';
import { dispatch } from '../src/lib/research/jobs/dispatcher';
import { claimJob } from '../src/lib/research/storage/jobs';
import { runDossierQa } from '../src/lib/research/qa/dossier-qa';
import type { ResearchJob } from '../src/lib/research/storage/jobs';

const SECTION_KEYS = [
  'executive_summary', 'key_findings', 'traditions_analysis', 'convergence_deep_dive',
  'advocate_case', 'skeptic_case', 'jaw_drop_layers', 'faith_perspectives',
  'legendary_patterns', 'circumstantial_convergence', 'open_questions',
  'how_cultures_describe', 'sources',
];
const WORKER = `local-research-${process.pid}`;
const sb = createServerSupabaseClient();
const t0 = Date.now();
const log = (msg: string) => console.log(`[${((Date.now() - t0) / 60000).toFixed(1)}m] ${msg}`);

async function insertClaimed(sessionId: string, topic: string, jobType: string, params: Record<string, unknown>, after: string[] = []): Promise<ResearchJob> {
  const now = new Date();
  const { data, error } = await sb.from('research_jobs').insert({
    session_id: sessionId, topic, job_type: jobType, params,
    priority: 50, run_after_job_ids: after, requires_approval: false,
    status: 'running', locked_by: WORKER, locked_at: now.toISOString(),
    lock_expires_at: new Date(now.getTime() + 6 * 3600_000).toISOString(),
  }).select().single();
  if (error) throw new Error(`insert ${jobType}: ${error.message}`);
  return data as ResearchJob;
}

async function run(job: ResearchJob, attempts = 3): Promise<Record<string, unknown>> {
  let lastErr: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      const out = await dispatch(job);
      await sb.from('research_jobs').update({ status: 'complete', output_data: out, locked_by: null, locked_at: null, lock_expires_at: null, completed_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', job.id);
      return out;
    } catch (err) {
      lastErr = err;
      const label = `${job.job_type}${job.params.agent_id ? `:${job.params.agent_id}` : ''}${job.params.section_key ? `:${job.params.section_key}` : ''}`;
      log(`${label} attempt ${i} failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`);
      await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  await sb.from('research_jobs').update({ status: 'failed', last_error: msg, locked_by: null, updated_at: new Date().toISOString() }).eq('id', job.id);
  throw new Error(`${job.job_type} failed: ${msg}`);
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<unknown>) {
  const queue = [...items];
  const errors: unknown[] = [];
  await Promise.all(Array.from({ length: n }, async () => {
    while (queue.length) { try { await fn(queue.shift()!); } catch (e) { errors.push(e); } }
  }));
  return errors;
}

// ── Load the project ────────────────────────────────────────────────────────
const key = process.argv[2];
const resumeIdx = process.argv.indexOf('--resume');
const resumeSession = resumeIdx > 0 ? process.argv[resumeIdx + 1] : null;
if (!key) throw new Error('usage: run-research.mts <backlog id | topic>');
const { data: item } = await sb.from('research_backlog').select('*').or(`id.eq.${/^[0-9a-f-]{36}$/.test(key) ? key : '00000000-0000-0000-0000-000000000000'},topic.eq.${key}`).maybeSingle();
if (!item) throw new Error(`backlog item not found: ${key}`);
const topic: string = item.topic;
const title: string = item.title;
const questions: string[] = (item.research_questions ?? []).map(String);
const contextParts: string[] = [];
if (item.angle) contextParts.push(`TOPIC DESCRIPTION:\n${item.angle}`);
const sources = Array.isArray(item.key_sources) ? item.key_sources.join('\n') : (item.key_sources ?? '');
if (sources) contextParts.push(`SUPPLEMENTARY SOURCES:\n${sources}`);
const additionalContext = contextParts.length ? contextParts.join('\n\n') : undefined;
log(`project: ${title} (${topic}), ${questions.length} research questions`);

// ── Session + roster (same rules as /api/research/v2) ───────────────────────
let sessionId: string;
if (resumeSession) {
  sessionId = resumeSession;
  log(`resuming session ${sessionId} from cross-validation`);
} else {
const session = await createSession({ topic, title, research_questions: questions, description: item.angle ?? undefined, source_urls: sources || undefined });
sessionId = session.id;
await sb.from('research_backlog').update({ status: 'launched', launched_at: new Date().toISOString(), launched_session_id: sessionId }).eq('id', item.id);
const raci = assignRaci(topic, questions, undefined, additionalContext);
const responsible = RESEARCH_AGENTS.filter((a) => raci.responsible.includes(a.id)).slice(0, 15);
const accountable = RESEARCH_AGENTS.filter((a) => raci.accountable.includes(a.id) && !responsible.some((r) => r.id === a.id)).slice(0, 5);
const combined = [...responsible, ...accountable].slice(0, 20);
const agents = combined.length >= 5 ? combined : RESEARCH_AGENTS.slice(0, Math.max(5, combined.length));
log(`session ${sessionId}; ${agents.length} agents: ${agents.map((a) => a.id).join(', ')}`);

// ── Phase 1: agents ─────────────────────────────────────────────────────────
const agentJobs = await Promise.all(agents.map((a) => insertClaimed(sessionId, topic, 'agent_signal', { agent_id: a.id, topic, research_questions: questions, additional_context: additionalContext })));
const agentErrors = await pool(agentJobs, 5, (j) => run(j, 2));
log(`agents done (${agentJobs.length - agentErrors.length}/${agentJobs.length} succeeded)`);

// ── Phase 1b: evaluation (may queue expansion agents as ordinary jobs) ─────
const evalJob = await insertClaimed(sessionId, topic, 'agent_evaluation', { topic, research_questions: questions, initial_agent_ids: agents.map((a) => a.id), additional_context: additionalContext }, agentJobs.map((j) => j.id));
const evalOut = await run(evalJob);
const { data: expansion } = await sb.from('research_jobs').select('*').eq('session_id', sessionId).eq('job_type', 'agent_signal').eq('status', 'pending');
const claimed: ResearchJob[] = [];
for (const j of expansion ?? []) if (await claimJob(j.id, WORKER)) claimed.push({ ...(j as ResearchJob), status: 'running' });
await pool(claimed, 5, (j) => run(j, 2));
log(`evaluation: ${JSON.stringify(evalOut).slice(0, 160)}; ran ${claimed.length} expansion agents`);
}

// ── Phases 2-4: cross-validation (includes the yield gate), convergence, debate
const common = { topic, title };
for (const type of ['cross_validation', 'convergence_analysis', 'adversarial_debate']) {
  const j = await insertClaimed(sessionId, topic, type, type === 'cross_validation' ? { topic, research_questions: questions } : { topic });
  const out = await run(j);
  log(`${type} done ${type === 'cross_validation' ? JSON.stringify(out) : ''}`);
}

// ── Phases 5-8: outline, sections, assembly, editor ─────────────────────────
const outline = await insertClaimed(sessionId, topic, 'synthesis_outline', common);
await run(outline);
const sections = await Promise.all(SECTION_KEYS.map((section_key) => insertClaimed(sessionId, topic, 'synthesis_section', { section_key, outline_job_id: outline.id }, [outline.id])));
const sectionErrors = await pool(sections, 4, (j) => run(j));
if (sectionErrors.length) throw new Error(`${sectionErrors.length} section(s) failed`);
log('outline + 13 sections done');
const assembly = await insertClaimed(sessionId, topic, 'synthesis_assembly', common, sections.map((j) => j.id));
await run(assembly);
const editor = await insertClaimed(sessionId, topic, 'editor_pass', common, [assembly.id]);
await run(editor);
log('assembly + editor pass done');

// ── QA loop ─────────────────────────────────────────────────────────────────
const qa = await runDossierQa(topic, { maxRounds: 6 });
qa.log.forEach((l) => log(`qa ${l}`));
const { data: d } = await sb.from('topic_dossiers').select('title, slug, synthesized_output').eq('topic', topic).single();
const o = d?.synthesized_output as Record<string, unknown> | undefined;
log(`RESULT: ${qa.passed ? 'PASS' : 'FAIL'} | "${d?.title}" | slug ${d?.slug} | ${(o?.key_findings as unknown[])?.length ?? 0} key findings, ${(o?.sources as unknown[])?.length ?? 0} sources, convergence ${o?.convergence_score}`);
for (const i of qa.remaining.filter((x) => x.severity !== 'low').slice(0, 10)) log(`  remaining [${i.severity}/${i.kind}] ${i.path}: ${i.issue}`);
process.exit(0);
