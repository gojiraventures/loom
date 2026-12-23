/**
 * Published-post tracking — the data the Performance tab, analytics,
 * recycle and the generator's feedback loop read from.
 *
 * social_published_posts: one row per post that went out
 *   (X: first tweet id; Instagram/Facebook: Buffer post id).
 * social_engagement_snapshots: one row per metrics pull, latest also copied
 *   into social_published_posts.metrics.
 *
 * Recording is best-effort: a tracking failure is logged, never allowed to
 * fail or retry the post itself.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

export type Engagement = {
  likes: number;
  reposts: number;
  replies: number;
  impressions: number;
  clicks: number;
  bookmarks: number;
};

export async function recordPublishedPost(
  supabase: SupabaseClient,
  opts: { topic: string; platform: string; contentPieceId: string; platformPostId: string; publishedAt?: string; postUrl?: string },
): Promise<{ inserted: boolean; error?: string }> {
  try {
    const { data: existing } = await supabase
      .from('social_published_posts')
      .select('id')
      .eq('platform', opts.platform)
      .eq('platform_post_id', opts.platformPostId)
      .limit(1);
    if (existing && existing.length > 0) return { inserted: false };

    // post_url rides along in metrics (no dedicated column); engagementScore and
    // the generator's past-performance loop ignore non-metric keys, so it never
    // skews learning.
    const { error } = await supabase.from('social_published_posts').insert({
      topic: opts.topic,
      platform: opts.platform,
      platform_post_id: opts.platformPostId,
      content_piece_id: opts.contentPieceId,
      published_at: opts.publishedAt ?? new Date().toISOString(),
      metrics: opts.postUrl ? { post_url: opts.postUrl } : {},
    });
    if (error) {
      console.error(`[published-posts] insert failed for ${opts.platform} ${opts.platformPostId}:`, error.message);
      return { inserted: false, error: error.message };
    }
    return { inserted: true };
  } catch (err) {
    console.error('[published-posts] record failed:', String(err));
    return { inserted: false, error: String(err) };
  }
}

/** Store a metrics snapshot and copy it onto the published post. */
export async function recordEngagement(
  supabase: SupabaseClient,
  post: { id: string; topic: string; platform: string; content_type: string },
  m: Engagement,
  raw: Record<string, unknown>,
): Promise<string | null> {
  const { error: snapErr } = await supabase.from('social_engagement_snapshots').insert({
    published_post_id: post.id,
    platform: post.platform,
    topic: post.topic,
    content_type: post.content_type,
    ...m,
    raw_metrics: raw,
  });
  if (snapErr) return snapErr.message;

  const { error } = await supabase
    .from('social_published_posts')
    .update({ metrics: { ...m, updated_at: new Date().toISOString() } })
    .eq('id', post.id);
  return error?.message ?? null;
}

/** Same weighting as the analytics route: reposts > bookmarks > replies > clicks > likes. */
export function engagementScore(m: Partial<Engagement>): number {
  return (m.reposts ?? 0) * 6 + (m.bookmarks ?? 0) * 4 + (m.replies ?? 0) * 3 + (m.clicks ?? 0) * 2 + (m.likes ?? 0);
}
