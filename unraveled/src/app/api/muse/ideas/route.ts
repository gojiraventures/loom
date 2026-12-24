/**
 * GET /api/muse/ideas?limit=
 *
 * Ranked content ideas tied to our articles (untapped first, proven performers
 * boosted, with a concrete angle per idea). Muse picks one and calls /generate.
 * Read-only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError, musePausedError } from '@/lib/muse/auth';
import { rankContentIdeas } from '@/lib/social/idea-engine';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;
  const paused = await musePausedError();
  if (paused) return paused;

  const { searchParams } = new URL(req.url);
  const limit = Math.min(Number(searchParams.get('limit') ?? 20) || 20, 50);

  const ideas = await rankContentIdeas(createServerSupabaseClient(), limit);
  return NextResponse.json({ count: ideas.length, ideas });
}
