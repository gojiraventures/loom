/**
 * Social-generation job store for the Muse connector (async /generate).
 *
 * Generation runs longer than a request can wait, so POST /generate creates a
 * job, kicks the work off in the background (after()), and returns a job id.
 * Muse polls GET /generate?job_id=... These helpers wrap social_generation_jobs
 * (see migration 011). A 'running' job that hasn't updated in STALE_MS is
 * reported as 'stale' so Muse can retry instead of polling forever.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { GenerateOutcome } from '@/lib/social/generate';

export const STALE_MS = 6 * 60_000; // longer than the 300s function cap

export interface SocialGenJob {
  id: string;
  topic: string;
  status: 'queued' | 'running' | 'done' | 'failed' | 'partial';
  idempotency_key: string | null;
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  updated_at: string;
}

/** An existing job for this idempotency key, if any (prevents double-spend on retry). */
export async function findJobByIdempotencyKey(
  supabase: SupabaseClient,
  key: string,
): Promise<SocialGenJob | null> {
  const { data } = await supabase
    .from('social_generation_jobs')
    .select('*')
    .eq('idempotency_key', key)
    .maybeSingle();
  return (data as SocialGenJob | null) ?? null;
}

/** A queued/running job for this topic, if any (concurrent double-spend guard). */
export async function findInFlightJobForTopic(
  supabase: SupabaseClient,
  topic: string,
): Promise<SocialGenJob | null> {
  const { data } = await supabase
    .from('social_generation_jobs')
    .select('*')
    .eq('topic', topic)
    .in('status', ['queued', 'running'])
    .order('created_at', { ascending: false })
    .limit(1);
  const job = (data?.[0] as SocialGenJob | undefined) ?? null;
  // A stranded 'running' job (function was killed) shouldn't block forever.
  if (job && job.status === 'running' && Date.now() - Date.parse(job.updated_at) > STALE_MS) return null;
  return job;
}

export async function createJob(
  supabase: SupabaseClient,
  topic: string,
  idempotencyKey: string | null,
): Promise<SocialGenJob> {
  const { data, error } = await supabase
    .from('social_generation_jobs')
    .insert({ topic, idempotency_key: idempotencyKey, status: 'queued' })
    .select('*')
    .single();
  if (error) throw new Error(`createJob: ${error.message}`);
  return data as SocialGenJob;
}

export async function getJob(supabase: SupabaseClient, id: string): Promise<SocialGenJob | null> {
  const { data } = await supabase.from('social_generation_jobs').select('*').eq('id', id).maybeSingle();
  return (data as SocialGenJob | null) ?? null;
}

export async function markRunning(supabase: SupabaseClient, id: string): Promise<void> {
  await supabase
    .from('social_generation_jobs')
    .update({ status: 'running', updated_at: new Date().toISOString() })
    .eq('id', id);
}

export async function finishJob(
  supabase: SupabaseClient,
  id: string,
  outcome: GenerateOutcome,
): Promise<void> {
  const base = { updated_at: new Date().toISOString() };
  if (outcome.ok) {
    const { ok: _ok, ...result } = outcome;
    void _ok;
    // A leg failed even after retry → 'partial' so Muse reruns rather than
    // accepting a pack with (e.g.) zero Instagram. The good drafts are still saved.
    const status = outcome.partial ? 'partial' : 'done';
    await supabase.from('social_generation_jobs').update({ ...base, status, result }).eq('id', id);
  } else {
    await supabase.from('social_generation_jobs').update({ ...base, status: 'failed', error: outcome.error }).eq('id', id);
  }
}

export async function failJob(supabase: SupabaseClient, id: string, message: string): Promise<void> {
  await supabase
    .from('social_generation_jobs')
    .update({ status: 'failed', error: message, updated_at: new Date().toISOString() })
    .eq('id', id);
}

/** Shape a job for the API response, reporting a stranded running job as 'stale'. */
export function jobView(job: SocialGenJob) {
  const stale = job.status === 'running' && Date.now() - Date.parse(job.updated_at) > STALE_MS;
  return {
    job_id: job.id,
    topic: job.topic,
    status: stale ? 'stale' : job.status,
    created_at: job.created_at,
    updated_at: job.updated_at,
    // 'partial' carries the result too (what it got) plus the notes explaining
    // which leg failed — Muse should rerun, not accept it.
    ...((job.status === 'done' || job.status === 'partial') && job.result ? job.result : {}),
    ...(job.status === 'failed' && job.error ? { error: job.error } : {}),
    ...(stale ? { error: 'Generation did not finish in time; retry.' } : {}),
  };
}
