/**
 * POST /api/admin/social/generate
 * Body: { topic: string }
 *
 * Thin admin wrapper around the shared generator (src/lib/social/generate.ts),
 * which both this route and the Muse connector's /generate call. Reads the
 * topic's synthesized_output, runs Claude with both voice profiles, and replaces
 * the topic's DRAFT/REJECTED pieces with a fresh week of X/IG/FB content;
 * approved/scheduled/published pieces are left untouched.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { generateSocialForTopic } from '@/lib/social/generate';

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const { topic } = (await req.json()) as { topic?: string };
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const result = await generateSocialForTopic(createServerSupabaseClient(), topic);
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
    facts: result.facts,
    door_fact: result.door_fact,
    notes: result.notes,
    repetition_report: result.repetition_report,
  });
}
