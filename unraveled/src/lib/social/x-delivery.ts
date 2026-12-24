import type { SupabaseClient } from '@supabase/supabase-js';
import { postTweet, TweetRejected, uploadMedia } from '@/lib/external/x-api';
import { articleUrlFor, selectedImageUrls, tagArticleLinks, type QueueablePiece } from './buffer-queue';
import { recordPublishedPost } from './published-posts';
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';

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

export function planXPosts(piece: QueueablePiece, mode: 'manual' | 'scheduled', slug?: string | null) {
  const meta = { ...piece.supplementary };
  const raw = Array.isArray(meta.posts) ? meta.posts : [];
  const thread = mode === 'manual' ? raw.length > 1 : piece.content_type === 'launch_thread';
  const posts = thread ? raw : [raw[0] ?? piece.text_content];
  if (!posts.length || posts.some((p) => typeof p !== 'string' || !p.trim()))
    throw new Error('Missing post text.');
  let plan = meta.x_pending_posts;
  if (!Array.isArray(plan)) {
    const url = articleUrlFor(slug, piece.topic);
    plan =
      mode === 'scheduled'
        ? withArticleLink(posts, url).map((t) => tagArticleLinks(t, 'x', piece.content_type))
        : thread || posts[0].includes(url)
          ? posts
          : [posts[0] + '\n\n' + url];
  }
  if (!Array.isArray(plan) || !plan.length || plan.some((p) => typeof p !== 'string' || !p.trim()))
    throw Error('Invalid saved thread');
  return plan as string[];
}

type Piece = QueueablePiece & { status: string; updated_at: string | null };

async function firstImage(db: SupabaseClient, id: string) {
  const images = await selectedImageUrls(db, id, true);
  if (!images.length) return undefined;
  if (!images[0]?.trim()) throw new Error('The first slide has no image.');
  try {
    const response = await fetch(images[0], { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error();
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length) throw new Error();
    const mediaId = await uploadMedia(bytes, 'image/png');
    if (!mediaId?.trim()) throw new Error();
    return mediaId;
  } catch {
    throw new Error('X image delivery failed. Check the selected design and retry. No tweet was sent.');
  }
}

function failure(error: string, status = 502) {
  return { ok: false as const, error, status };
}

// Both send paths use the same receipts. An unresolved in-flight marker blocks
// replay after an interrupted request until the actual X account is reconciled.
export async function deliverX(db: SupabaseClient, piece: Piece, mode: 'manual' | 'scheduled') {
  if (await switchOn('social_posting_paused')) return failure(PAUSED_MESSAGES.social_posting_paused, 423);
  if (
    piece.platform !== 'x' ||
    !(piece.status === 'scheduled' || (mode === 'manual' && piece.status === 'approved'))
  ) {
    return failure('Only approved or scheduled X posts can be sent.', 409);
  }
  const meta = { ...piece.supplementary };
  const uncertain = 'Delivery unconfirmed. Check X and reconcile the saved thread before retrying.';
  if (meta.x_sending) return failure(uncertain, 409);
  const ids = Array.isArray(meta.posted_tweet_ids) ? [...meta.posted_tweet_ids] : [];
  if (mode === 'manual' && ids.length) {
    return failure('Part of this thread is already live. Schedule it to resume.', 409);
  }

  const token = crypto.randomUUID();
  const table = () => db.from('social_content_pieces');
  const save = async (changes: Record<string, unknown>) => {
    const { data, error } = await table()
      .update({ ...changes, updated_at: new Date().toISOString() })
      .eq('id', piece.id)
      .eq('supplementary->>x_sending', token)
      .select('id')
      .single();
    if (error || !data) throw new Error('Failed to save X delivery state.');
  };

  let claimed = false;
  let inFlight = false;
  try {
    const claim = table()
      .update({ supplementary: { ...meta, x_sending: token } })
      .eq('id', piece.id)
      .eq('status', piece.status)
      .is('supplementary->>x_sending', null);
    const version =
      piece.updated_at == null ? claim.is('updated_at', null) : claim.eq('updated_at', piece.updated_at);
    const { data, error } = await version.select('id').maybeSingle();
    if (error) return failure('Could not reserve the X post. Refresh before retrying.');
    if (!data) return failure('Post changed or already sending. Refresh the queue.', 409);
    claimed = true;

    const { data: dossier } = Array.isArray(meta.x_pending_posts)
      ? { data: null }
      : await db.from('topic_dossiers').select('slug').eq('topic', piece.topic).single();
    const plan = planXPosts(piece, mode, dossier?.slug);
    if (
      !Array.isArray(plan) ||
      !plan.length ||
      plan.length < ids.length ||
      plan.some((t) => typeof t !== 'string' || !t.trim())
    ) {
      throw new Error('Invalid saved thread. Review the post before retrying.');
    }
    const mediaId = ids.length ? undefined : await firstImage(db, piece.id);
    for (let i = ids.length; i < plan.length; i++) {
      inFlight = true;
      const tweet = await postTweet(plan[i], {
        ...(i === 0 && mediaId ? { mediaIds: [mediaId] } : {}),
        ...(i > 0 ? { replyToId: ids[i - 1] } : {}),
      });
      if (!tweet?.id) throw new Error(uncertain);
      ids.push(tweet.id);
      meta.posted_tweet_ids = [...ids];
      meta.x_pending_posts = plan;
      await save({ supplementary: { ...meta, x_sending: token } });
      inFlight = false;
      if (i + 1 < plan.length) await new Promise((resolve) => setTimeout(resolve, 500));
    }
    const url = `https://x.com/i/web/status/${ids[0]}`;
    const clean = { ...meta };
    for (const key of ['post_attempts', 'post_error', 'posted_tweet_ids', 'x_pending_posts'])
      delete clean[key];
    await save({
      status: 'published',
      ...(mode === 'manual' ? { scheduled_at: new Date().toISOString() } : {}),
      supplementary: { ...clean, published_tweet_ids: ids, published_tweet_url: url },
    });
    await recordPublishedPost(db, {
      topic: piece.topic,
      platform: 'x',
      contentPieceId: piece.id,
      platformPostId: ids[0],
    });
    return {
      ok: true as const,
      tweet_count: ids.length,
      tweet_ids: ids,
      tweet_url: url,
      had_image: !!mediaId,
    };
  } catch (err) {
    if (!claimed) return failure('Unable to reserve the X post. Refresh the queue.');
    const unknown = inFlight && !(err instanceof TweetRejected);
    const message = unknown ? uncertain : err instanceof Error ? err.message : 'X delivery failed.';
    const attempts = (Number(meta.post_attempts) || 0) + 1;
    const hold = unknown || (mode === 'scheduled' && attempts >= MAX_ATTEMPTS);
    try {
      await save({
        supplementary: {
          ...meta,
          post_error: message,
          post_attempts: attempts,
          ...(unknown ? { x_sending: token } : {}),
        },
        ...(hold ? { status: 'approved', scheduled_at: null } : {}),
      });
    } catch {
      return failure(uncertain);
    }
    return failure(message);
  }
}
