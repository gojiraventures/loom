/**
 * GET /api/cron/social-metrics
 *
 * Runs every 6 hours via Vercel Cron. Pulls engagement for posts published in
 * the last 30 days and records a snapshot per post:
 *   - X: public_metrics for the first tweet (one call per 100 posts)
 *   - Instagram / Facebook: Buffer post metrics (Buffer refreshes ~daily)
 *
 * Feeds the Performance tab, analytics, recycle, and the generator's
 * "what worked" prompt block.
 *
 * Auth: Bearer ${CRON_SECRET}
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { getTweetMetrics, xApiAvailable } from '@/lib/external/x-api';
import { bufferAvailable, getBufferPost } from '@/lib/external/buffer-api';
import { recordEngagement, type Engagement } from '@/lib/social/published-posts';

export const maxDuration = 120;

const LOOKBACK_DAYS = 30;

type PostRow = { id: string; topic: string; platform: string; platform_post_id: string; content_piece_id: string };

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createServerSupabaseClient();
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000).toISOString();

  const { data: posts, error } = await supabase
    .from('social_published_posts')
    .select('id, topic, platform, platform_post_id, content_piece_id')
    .gte('published_at', since);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!posts || posts.length === 0) return NextResponse.json({ ok: true, updated: 0 });

  const rows = posts as PostRow[];
  const { data: pieces } = await supabase
    .from('social_content_pieces')
    .select('id, content_type')
    .in('id', [...new Set(rows.map((p) => p.content_piece_id))]);
  const typeOf = new Map((pieces ?? []).map((p) => [p.id as string, p.content_type as string]));

  let updated = 0;
  const errors: string[] = [];
  const save = async (post: PostRow, m: Engagement, raw: Record<string, unknown>) => {
    const err = await recordEngagement(
      supabase,
      { id: post.id, topic: post.topic, platform: post.platform, content_type: typeOf.get(post.content_piece_id) ?? 'unknown' },
      m,
      raw,
    );
    if (err) errors.push(`${post.platform} ${post.platform_post_id}: ${err}`);
    else updated++;
  };

  // ── X ──
  const xPosts = rows.filter((p) => p.platform === 'x');
  if (xPosts.length > 0 && xApiAvailable()) {
    try {
      const metrics = new Map((await getTweetMetrics(xPosts.map((p) => p.platform_post_id))).map((m) => [m.id, m]));
      for (const post of xPosts) {
        const m = metrics.get(post.platform_post_id);
        if (!m) continue; // deleted or not visible
        await save(post, {
          likes: m.like_count,
          reposts: m.retweet_count + m.quote_count,
          replies: m.reply_count,
          impressions: m.impression_count,
          clicks: 0, // link clicks aren't in public_metrics
          bookmarks: m.bookmark_count,
        }, { ...m });
      }
    } catch (err) {
      errors.push(`x: ${String(err)}`);
    }
  }

  // ── Instagram / Facebook via Buffer ──
  for (const post of rows.filter((p) => p.platform === 'instagram' || p.platform === 'facebook')) {
    if (!bufferAvailable(post.platform as 'instagram' | 'facebook')) continue;
    try {
      const info = await getBufferPost(post.platform_post_id);
      const v = info.metrics;
      if (Object.keys(v).length === 0) continue; // not sent yet or no metrics
      await save(post, {
        likes: v.reactions ?? v.likes ?? 0,
        reposts: (v.shares ?? 0) + (v.reposts ?? 0),
        replies: v.comments ?? 0,
        impressions: v.impressions ?? v.views ?? v.reach ?? 0,
        clicks: v.clicks ?? 0,
        bookmarks: v.saves ?? 0,
      }, { ...v, external_link: info.externalLink });
    } catch (err) {
      errors.push(`${post.platform} ${post.platform_post_id}: ${String(err)}`);
    }
    await new Promise((r) => setTimeout(r, 300)); // gentle on Buffer's rate limit
  }

  if (errors.length) console.warn('[social-metrics]', errors.slice(0, 10).join(' | '));
  return NextResponse.json({ ok: true, checked: rows.length, updated, errors: errors.length ? errors.slice(0, 20) : undefined });
}
