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
import { xApiAvailable, postTweet, uploadMedia } from '@/lib/external/x-api';
import { articleUrlFor, selectedImageUrls, tagArticleLinks } from '@/lib/social/buffer-queue';
import { recordPublishedPost } from '@/lib/social/published-posts';

export const maxDuration = 60;

const MAX_ATTEMPTS = 3;
const X_MAX_CHARS = 280;
const X_URL_CHARS = 23; // X counts every link as 23 characters

/** Approximate X's weighted length: links count 23, everything else per code point. */
function xLength(text: string): number {
  return [...text.replace(/https?:\/\/\S+/g, 'x'.repeat(X_URL_CHARS))].length;
}

/**
 * Make sure the article link appears somewhere in the posts without pushing a
 * tweet over 280: first tweet if it fits, else the last, else its own reply.
 */
function withArticleLink(posts: string[], articleUrl: string): string[] {
  if (posts.some((p) => p.includes('unraveledtruth.com'))) return posts;
  const fits = (t: string) => xLength(t) + 2 + X_URL_CHARS <= X_MAX_CHARS;
  if (fits(posts[0])) return [`${posts[0]}\n\n${articleUrl}`, ...posts.slice(1)];
  const last = posts.length - 1;
  if (last > 0 && fits(posts[last])) return [...posts.slice(0, last), `${posts[last]}\n\n${articleUrl}`];
  return [...posts, `Full research: ${articleUrl}`];
}

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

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
    let supplementary = (piece.supplementary ?? {}) as Record<string, unknown> & { posts?: string[] };
    const postedIds = Array.isArray(supplementary.posted_tweet_ids) ? [...supplementary.posted_tweet_ids as string[]] : [];

    try {
      const isThread = piece.content_type === 'launch_thread';

      const rawPosts: string[] = isThread
        ? (supplementary.posts ?? [])
        : [supplementary.posts?.[0] ?? piece.text_content ?? ''];

      if (rawPosts.length === 0 || !rawPosts[0]) {
        results.push({ id: piece.id, ok: false, error: 'No post text found' });
        continue;
      }

      const { data: dossier } = await supabase
        .from('topic_dossiers')
        .select('slug')
        .eq('topic', piece.topic)
        .single();
      // X counts every link as 23 chars, so UTM tags don't affect length
      const threadPosts = withArticleLink(rawPosts, articleUrlFor(dossier?.slug, piece.topic))
        .map((t) => tagArticleLinks(t, 'x', piece.content_type));

      // Attach the design card to the first tweet (only if it hasn't gone out yet)
      let mediaId: string | undefined;
      if (postedIds.length === 0) {
        const [imageUrl] = await selectedImageUrls(supabase, piece.id);
        if (imageUrl) {
          try {
            const imgRes = await fetch(imageUrl);
            if (imgRes.ok) mediaId = await uploadMedia(Buffer.from(await imgRes.arrayBuffer()), 'image/png');
          } catch (err) {
            console.warn(`[social-cron] Media upload failed for ${piece.id}, posting without image:`, String(err));
          }
        }
      }

      // Post the remaining tweets, saving each id as it lands
      for (let i = postedIds.length; i < threadPosts.length; i++) {
        const tweet = await postTweet(threadPosts[i], {
          ...(i === 0 && mediaId ? { mediaIds: [mediaId] } : {}),
          ...(i > 0 ? { replyToId: postedIds[i - 1] } : {}),
        });
        postedIds.push(tweet.id);
        supplementary = { ...supplementary, posted_tweet_ids: postedIds };
        await supabase.from('social_content_pieces').update({ supplementary }).eq('id', piece.id);
        if (i < threadPosts.length - 1) await new Promise((r) => setTimeout(r, 500));
      }

      const tweetUrl = `https://x.com/i/web/status/${postedIds[0]}`;
      const { posted_tweet_ids: _p, post_attempts: _a, post_error: _e, ...rest } = supplementary;

      await supabase
        .from('social_content_pieces')
        .update({
          status: 'published',
          supplementary: { ...rest, published_tweet_ids: postedIds, published_tweet_url: tweetUrl },
        })
        .eq('id', piece.id);

      await recordPublishedPost(supabase, { topic: piece.topic, platform: 'x', contentPieceId: piece.id, platformPostId: postedIds[0] });
      results.push({ id: piece.id, ok: true, url: tweetUrl });
      console.log(`[social-cron] X ${isThread ? 'thread' : 'post'} published → ${tweetUrl}`);

    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const attempts = (Number(supplementary.post_attempts) || 0) + 1;
      const givingUp = attempts >= MAX_ATTEMPTS;
      console.error(`[social-cron] Failed to post ${piece.id} (attempt ${attempts}/${MAX_ATTEMPTS}):`, msg);

      await supabase
        .from('social_content_pieces')
        .update({
          supplementary: { ...supplementary, posted_tweet_ids: postedIds, post_attempts: attempts, post_error: msg },
          // Off the schedule after repeated failures so it surfaces for a human
          ...(givingUp ? { status: 'approved', scheduled_at: null } : {}),
        })
        .eq('id', piece.id);

      results.push({ id: piece.id, ok: false, error: givingUp ? `${msg} (gave up after ${attempts} attempts)` : msg });
    }
  }

  return NextResponse.json({
    ok: true,
    posted: results.filter(r => r.ok).length,
    failed: results.filter(r => !r.ok).length,
    results,
  });
}
