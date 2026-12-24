/**
 * Muse social generation — asynchronous.
 *
 * POST /api/muse/generate { topic }  (optional Idempotency-Key header or
 *   idempotency_key in the body)
 *   → 202 { job_id, status: 'queued', poll } immediately. The actual generation
 *     runs the EXACT same vetted path as the admin route
 *     (src/lib/social/generate.ts) in the background via after(): drafts only,
 *     replaces draft/rejected pieces, never touches approved/scheduled/published.
 *
 * GET /api/muse/generate?job_id=...
 *   → { job_id, status, ... } — status is queued | running | done | failed |
 *     stale. When done, carries pieces_generated, by_platform, piece_ids, facts,
 *     repetition_report.
 *
 * Why async: dense topics take longer than the 300s function cap to generate; a
 * synchronous request closed mid-run (~270s at the gateway) left zero pieces and
 * no way for Muse to tell a slow success from a failure. The job id + an
 * idempotency key make retries safe and observable. Still read + trigger only.
 */
import { after, NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError, musePausedError } from '@/lib/muse/auth';
import { generateSocialForTopic } from '@/lib/social/generate';
import { checkGenerationGuard } from '@/lib/muse/guard';
import {
  createJob, failJob, findInFlightJobForTopic, findJobByIdempotencyKey,
  finishJob, getJob, jobView, markRunning,
} from '@/lib/muse/jobs';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;

  const jobId = (new URL(req.url).searchParams.get('job_id') ?? '').trim();
  if (!jobId) return NextResponse.json({ error: 'job_id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const job = await getJob(supabase, jobId);
  if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 });
  return NextResponse.json(jobView(job));
}

export async function POST(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;
  const paused = await musePausedError();
  if (paused) return paused;

  let body: { topic?: unknown; idempotency_key?: unknown; lead_fact?: unknown; angle?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  // Optional angle hint: Muse knows the audience, the generator keeps copy control.
  const leadFact =
    (typeof body.lead_fact === 'string' ? body.lead_fact.trim() : '') ||
    (typeof body.angle === 'string' ? body.angle.trim() : '') ||
    undefined;

  const idempotencyKey =
    req.headers.get('idempotency-key')?.trim() ||
    (typeof body.idempotency_key === 'string' ? body.idempotency_key.trim() : '') ||
    null;

  const supabase = createServerSupabaseClient();

  // Idempotent retry: same key → return the original job, never a second run.
  if (idempotencyKey) {
    const existing = await findJobByIdempotencyKey(supabase, idempotencyKey);
    if (existing) return NextResponse.json({ ...jobView(existing), reused: true }, { status: 200 });
  }

  // Concurrent double-spend guard: a queued/running job for this topic wins.
  const inFlight = await findInFlightJobForTopic(supabase, topic);
  if (inFlight) return NextResponse.json({ ...jobView(inFlight), reused: true }, { status: 202 });

  // Cost guard (per-topic cooldown + daily cap).
  const guard = await checkGenerationGuard(supabase, topic);
  if (!guard.allowed) {
    const headers = guard.retryAfterSeconds ? { 'Retry-After': String(guard.retryAfterSeconds) } : undefined;
    return NextResponse.json(
      { error: guard.reason, retry_after_seconds: guard.retryAfterSeconds },
      { status: 429, ...(headers ? { headers } : {}) },
    );
  }

  let job;
  try {
    job = await createJob(supabase, topic, idempotencyKey);
  } catch (err) {
    return NextResponse.json(
      { error: `Could not queue generation (is migration 011_social_generation_jobs applied?): ${String(err)}` },
      { status: 500 },
    );
  }

  // Run the generation in the background and record the outcome on the job.
  after(async () => {
    const bg = createServerSupabaseClient();
    try {
      await markRunning(bg, job.id);
      const outcome = await generateSocialForTopic(bg, topic, { leadFact });
      await finishJob(bg, job.id, outcome);
    } catch (err) {
      await failJob(bg, job.id, err instanceof Error ? err.message : String(err)).catch(() => {});
    }
  });

  return NextResponse.json(
    {
      job_id: job.id,
      status: 'queued',
      topic,
      poll: `/api/muse/generate?job_id=${job.id}`,
    },
    { status: 202 },
  );
}
