/**
 * GET /api/cron/social-post
 *
 * Called by Vercel Cron every 15 minutes.
 * Handles ALL scheduled X posts:
 *   - launch_thread  → posted as a reply chain (thread)
 *   - everything else → posted as a single tweet (text_content or supplementary.posts[0])
 *
 * The selected design card is attached to the first tweet as media. (It used
 * to be promoted to the topic's featured image, which replaced the article's
 * hero on the website.) Instagram and Facebook are handled by Buffer directly.
 *
 * Safe to re-run: each tweet id is saved as soon as it posts
 * (supplementary.posted_tweet_ids), and a retry resumes after the last one
 * instead of re-posting the thread. After MAX_ATTEMPTS failures the piece is
 * taken off the schedule (status back to approved, post_error set).
 *
 * Auth: Bearer ${CRON_SECRET}
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { xApiAvailable } from '@/lib/external/x-api';
import { deliverX } from '@/lib/social/x-delivery';
import { switchOn } from '@/lib/ops-switches';

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (await switchOn('social_posting_paused')) return NextResponse.json({ ok: true, paused: true, posted: 0 });

  const supabase = createServerSupabaseClient();
  const now = new Date();

  // All scheduled X posts — threads and standalone
  const { data: duePieces, error } = await supabase
    .from('social_content_pieces')
    .select('*')
    .eq('platform', 'x')
    .eq('status', 'scheduled')
    .not('scheduled_at', 'is', null)
    .lte('scheduled_at', now.toISOString())
    .order('scheduled_at');

  if (error) {
    console.error('[social-cron] DB error:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!duePieces || duePieces.length === 0) {
    return NextResponse.json({ ok: true, posted: 0 });
  }

  if (!xApiAvailable()) {
    return NextResponse.json({ error: 'X API not configured' }, { status: 503 });
  }

  const results: { id: string; ok: boolean; url?: string; error?: string }[] = [];

  for (const piece of duePieces) {
    const result = await deliverX(supabase, piece, 'scheduled');
    results.push(result.ok
      ? { id: piece.id, ok: true, url: result.tweet_url }
      : { id: piece.id, ok: false, error: result.error });
  }

  return NextResponse.json({
    ok: true,
    posted: results.filter(r => r.ok).length,
    failed: results.filter(r => !r.ok).length,
    results,
  });
}
