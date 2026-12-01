/**
 * Re-synthesize dossiers with the fixed pipeline, then run the QA loop until
 * each article is clean. Runs locally (no Vercel time limit) against the
 * production database with the service-role key.
 *
 *   npx tsx --env-file=.env.local scripts/rerun-dossiers.mts <slug|topic> [...]
 *   npx tsx --env-file=.env.local scripts/rerun-dossiers.mts --qa-only <slug> [...]
 *
 * Per article:
 *   1. Use the topic's latest complete research session (findings + debate).
 *   2. If live, take it offline while it is rebuilt (never show half-fixed text).
 *   3. Create the synthesis jobs already claimed by this worker (status
 *      'running', long lock) so the production cron, which runs older code,
 *      can never pick them up; run them here in dependency order.
 *   4. Run the QA loop (deterministic + Perplexity fact-check + Gemini
 *      contradiction check, fixes, re-check).
 *   5. Passed: republish if it was live (keeping its title, slug and original
 *      publish date). Failed: leave it offline and report why.
 */
import { createServerSupabaseClient } from '../src/lib/supabase';
import { dispatch } from '../src/lib/research/jobs/dispatcher';
import { runDossierQa } from '../src/lib/research/qa/dossier-qa';
import type { ResearchJob } from '../src/lib/research/storage/jobs';

const SECTION_KEYS = [
  'executive_summary', 'key_findings', 'traditions_analysis', 'convergence_deep_dive',
  'advocate_case', 'skeptic_case', 'jaw_drop_layers', 'faith_perspectives',
  'legendary_patterns', 'circumstantial_convergence', 'open_questions',
  'how_cultures_describe', 'sources',
];
const WORKER = `local-rerun-${process.pid}`;
const sb = createServerSupabaseClient();
const log = (topic: string, msg: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${topic.slice(0, 40).padEnd(40)} ${msg}`);

async function insertClaimed(sessionId: string, topic: string, jobType: string, params: Record<string, unknown>, after: string[] = []): Promise<ResearchJob> {
  const now = new Date();
  const { data, error } = await sb.from('research_jobs').insert({
    session_id: sessionId, topic, job_type: jobType, params,
    priority: 50, run_after_job_ids: after, requires_approval: false,
    status: 'running', locked_by: WORKER, locked_at: now.toISOString(),
    lock_expires_at: new Date(now.getTime() + 4 * 3600_000).toISOString(),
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
      job.output_data = out;
      return out;
    } catch (err) {
      lastErr = err;
      log(job.topic, `${job.job_type}${job.params.section_key ? `:${job.params.section_key}` : ''} attempt ${i} failed: ${err instanceof Error ? err.message.slice(0, 300) : String(err)}`);
      await new Promise((r) => setTimeout(r, 3000 * i));
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  await sb.from('research_jobs').update({ status: 'failed', last_error: msg, locked_by: null, updated_at: new Date().toISOString() }).eq('id', job.id);
  throw new Error(`${job.job_type}${job.params.section_key ? `:${job.params.section_key}` : ''} failed: ${msg}`);
}

async function pool<T>(items: T[], n: number, fn: (t: T) => Promise<unknown>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => { while (queue.length) await fn(queue.shift()!); }));
}

interface Outcome { key: string; topic: string; title: string; wasLive: boolean; passed: boolean; republished: boolean; note: string; remaining: string[] }

async function resynthesize(topic: string, title: string): Promise<void> {
  const { data: sessions } = await sb.from('research_sessions').select('id, status, created_at').eq('topic', topic).eq('status', 'complete').order('created_at', { ascending: false });
  let sessionId: string | null = null;
  for (const s of sessions ?? []) {
    const [{ count: debates }, { count: findings }] = await Promise.all([
      sb.from('debate_records').select('id', { count: 'exact', head: true }).eq('session_id', s.id),
      sb.from('agent_findings').select('id', { count: 'exact', head: true }).eq('session_id', s.id),
    ]);
    if ((debates ?? 0) > 0 && (findings ?? 0) > 0) { sessionId = s.id; break; }
  }
  if (!sessionId) throw new Error('no complete session with findings and a debate');

  const common = { topic, title, allow_overwrite_published: true };
  const outline = await insertClaimed(sessionId, topic, 'synthesis_outline', common);
  await run(outline);
  log(topic, 'outline done');

  const sections = await Promise.all(SECTION_KEYS.map((section_key) =>
    insertClaimed(sessionId!, topic, 'synthesis_section', { section_key, outline_job_id: outline.id }, [outline.id])));
  await pool(sections, 4, (j) => run(j));
  log(topic, `${sections.length} sections done`);

  const assembly = await insertClaimed(sessionId, topic, 'synthesis_assembly', common, sections.map((j) => j.id));
  await run(assembly);
  const editor = await insertClaimed(sessionId, topic, 'editor_pass', common, [assembly.id]);
  await run(editor);
  log(topic, 'assembly + editor pass done');
}

async function processOne(key: string, qaOnly: boolean): Promise<Outcome> {
  const cols = 'topic, title, slug, published, published_at';
  const { data: bySlug } = await sb.from('topic_dossiers').select(cols).eq('slug', key).maybeSingle();
  const d = bySlug ?? (await sb.from('topic_dossiers').select(cols).eq('topic', key).maybeSingle()).data;
  if (!d) return { key, topic: key, title: '?', wasLive: false, passed: false, republished: false, note: 'not found', remaining: [] };
  const { topic, title, published_at, slug } = d;
  // Articles that were live when the work started (an interrupted run may
  // already have taken them offline) are republished when they pass.
  const liveKeys = new Set((process.env.RERUN_LIVE_KEYS ?? '').split(',').map((x) => x.trim()).filter(Boolean));
  const wasLive = d.published || liveKeys.has(key) || (slug ? liveKeys.has(slug) : false);

  try {
    if (wasLive) {
      await sb.from('topic_dossiers').update({ published: false }).eq('topic', topic);
      log(topic, 'taken offline for rebuild');
    }
    if (!qaOnly) await resynthesize(topic, title);

    // Live articles keep their title (it is promoted elsewhere); slug is never changed by assembly
    if (wasLive) {
      const { data: cur } = await sb.from('topic_dossiers').select('synthesized_output').eq('topic', topic).single();
      const so = cur?.synthesized_output as Record<string, unknown> | null;
      if (so) await sb.from('topic_dossiers').update({ title, synthesized_output: { ...so, title } }).eq('topic', topic);
    }

    const qa = await runDossierQa(topic, { maxRounds: 6 });
    qa.log.forEach((l) => log(topic, l));
    const remaining = qa.remaining.filter((i) => i.severity !== 'low').map((i) => `[${i.severity}/${i.kind}] ${i.path}: ${i.issue}`);

    let republished = false;
    if (qa.passed && wasLive) {
      await sb.from('topic_dossiers').update({ published: true, published_at, slug }).eq('topic', topic);
      republished = true;
      log(topic, 'republished');
    }
    return { key, topic, title, wasLive, passed: qa.passed, republished, note: qaOnly ? 'qa only' : 'resynthesized', remaining };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log(topic, `ERROR ${msg}`);
    return { key, topic, title, wasLive, passed: false, republished: false, note: `error: ${msg}`, remaining: [] };
  }
}

const args = process.argv.slice(2);
const qaOnly = args.includes('--qa-only');
const keys = args.filter((a) => !a.startsWith('--'));
const concurrency = Number(process.env.RERUN_CONCURRENCY ?? 3);
const outcomes: Outcome[] = [];
await pool(keys, concurrency, async (k) => { outcomes.push(await processOne(k, qaOnly)); });

console.log('\n=== RESULTS ===');
for (const o of outcomes) {
  console.log(`${o.passed ? 'PASS' : 'FAIL'} ${o.wasLive ? (o.republished ? 'live→republished' : 'live→OFFLINE') : 'draft'} | ${o.title} | ${o.note}`);
  for (const r of o.remaining.slice(0, 8)) console.log(`     ${r}`);
}
const fs = await import('node:fs');
fs.writeFileSync(process.env.RERUN_REPORT ?? 'rerun-report.json', JSON.stringify(outcomes, null, 2));
