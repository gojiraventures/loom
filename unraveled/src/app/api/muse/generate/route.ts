/**
 * POST /api/muse/generate  { topic }
 *
 * Muse triggers our vetted social generation for a topic. Runs the EXACT same
 * path as the admin route (src/lib/social/generate.ts): drafts only, replaces
 * draft/rejected pieces, never touches approved/scheduled/published. Guarded by
 * a cost limiter so a Muse retry loop can't run up model spend.
 *
 * Read + trigger only — Muse never approves, schedules, or publishes here.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError } from '@/lib/muse/auth';
import { generateSocialForTopic } from '@/lib/social/generate';
import { checkGenerationGuard } from '@/lib/muse/guard';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const topic = typeof (body as { topic?: unknown })?.topic === 'string' ? (body as { topic: string }).topic.trim() : '';
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const supabase = createServerSupabaseClient();

  const guard = await checkGenerationGuard(supabase, topic);
  if (!guard.allowed) {
    const headers = guard.retryAfterSeconds ? { 'Retry-After': String(guard.retryAfterSeconds) } : undefined;
    return NextResponse.json(
      { error: guard.reason, retry_after_seconds: guard.retryAfterSeconds },
      { status: 429, ...(headers ? { headers } : {}) },
    );
  }

  const result = await generateSocialForTopic(supabase, topic);
  if (!result.ok) {
    return NextResponse.json(
      result.raw ? { error: result.error, raw: result.raw } : { error: result.error },
      { status: result.status },
    );
  }
  return NextResponse.json({
    ok: true,
    topic: result.topic,
    pieces_generated: result.pieces_generated,
    by_platform: result.by_platform,
    piece_ids: result.piece_ids,
    facts: result.facts,
    repetition_report: result.repetition_report,
  });
}
