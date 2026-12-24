/**
 * Buffer GraphQL API client.
 *
 * Handles Instagram, Facebook, and single X posts.
 * X threads (launch_thread) are handled by the direct X API.
 *
 * Required env vars:
 *   BUFFER_ACCESS_TOKEN          — OIDC token from buffer.com/publish/settings/api
 *   BUFFER_INSTAGRAM_CHANNEL_ID  — Buffer channel ID for Instagram
 *   BUFFER_FACEBOOK_CHANNEL_ID   — Buffer channel ID for Facebook page
 *   BUFFER_TWITTER_CHANNEL_ID    — Buffer channel ID for X / Twitter
 */
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';

const BUFFER_GRAPHQL = 'https://api.buffer.com/graphql';

// 'x' is the DB platform name; Buffer uses 'twitter'. Both are accepted.
export type BufferPlatform = 'instagram' | 'facebook' | 'twitter' | 'x';

function normalizePlatform(platform: BufferPlatform): 'instagram' | 'facebook' | 'twitter' {
  return platform === 'x' ? 'twitter' : platform;
}

export function bufferAvailable(platform?: BufferPlatform): boolean {
  if (!process.env.BUFFER_ACCESS_TOKEN) return false;
  if (!platform) return true;
  const channelVar: Record<string, string> = {
    instagram: 'BUFFER_INSTAGRAM_CHANNEL_ID',
    facebook:  'BUFFER_FACEBOOK_CHANNEL_ID',
    twitter:   'BUFFER_TWITTER_CHANNEL_ID',
  };
  return !!process.env[channelVar[normalizePlatform(platform)]];
}

function channelId(platform: BufferPlatform): string {
  const norm = normalizePlatform(platform);
  const ids: Record<string, string | undefined> = {
    instagram: process.env.BUFFER_INSTAGRAM_CHANNEL_ID,
    facebook:  process.env.BUFFER_FACEBOOK_CHANNEL_ID,
    twitter:   process.env.BUFFER_TWITTER_CHANNEL_ID,
  };
  const id = ids[norm];
  if (!id) throw new Error(`BUFFER_${norm.toUpperCase()}_CHANNEL_ID not set`);
  return id;
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const token = process.env.BUFFER_ACCESS_TOKEN;
  if (!token) throw new Error('BUFFER_ACCESS_TOKEN not set');

  const res = await fetch(BUFFER_GRAPHQL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  });

  const json = await res.json() as { data?: T; errors?: { message: string }[] };

  if (json.errors?.length) {
    throw new Error(`Buffer GraphQL error: ${json.errors.map(e => e.message).join(', ')}`);
  }
  if (!res.ok) throw new Error(`Buffer API HTTP ${res.status}`);

  return json.data as T;
}

// ── Create post ───────────────────────────────────────────────────────────────

const CREATE_POST_MUTATION = `
  mutation CreatePost($input: CreatePostInput!) {
    createPost(input: $input) {
      ... on PostActionSuccess {
        post { id status dueAt }
      }
      ... on MutationError {
        message
      }
    }
  }
`;

interface CreatePostResult {
  createPost: {
    post?: { id: string; status: string; dueAt: string };
    message?: string;
  };
}

/**
 * Send a post to Buffer.
 *
 * @param platform    - instagram | facebook | twitter
 * @param text        - caption / tweet text
 * @param images      - images in order (required for Instagram); several make a carousel.
 *                      Each may carry altText for screen readers.
 * @param scheduledAt - ISO 8601 UTC string; omit to post immediately (shareNow)
 */
export async function postViaBuffer(
  platform: BufferPlatform,
  text: string,
  images?: string | (string | { url: string; altText?: string })[],
  scheduledAt?: string,
): Promise<string> {
  if (await switchOn('social_posting_paused')) throw new Error(PAUSED_MESSAGES.social_posting_paused);
  const chId = channelId(platform);

  const input: Record<string, unknown> = {
    channelId: chId,
    text,
    mode: scheduledAt ? 'customScheduled' : 'shareNow',
    schedulingType: 'automatic',
  };

  if (scheduledAt) input.dueAt = scheduledAt;

  // assets is an ordered list; each entry holds exactly one of image/video/document.
  const list = (Array.isArray(images) ? images : images ? [images] : [])
    .map((img) => (typeof img === 'string' ? { url: img } : img))
    .filter((img) => img.url);
  if (list.length > 0) {
    input.assets = list.map(({ url, altText }) => ({
      image: { url, ...(altText ? { metadata: { altText } } : {}) },
    }));
  }

  if (platform === 'instagram') {
    input.metadata = {
      instagram: { type: 'post', shouldShareToFeed: true },
    };
  }

  if (platform === 'facebook') {
    input.metadata = {
      facebook: { type: 'post' },
    };
  }

  const data = await gql<CreatePostResult>(CREATE_POST_MUTATION, { input });

  if (data.createPost.message) {
    throw new Error(`Buffer rejected post: ${data.createPost.message}`);
  }
  if (!data.createPost.post) {
    throw new Error('Buffer createPost returned no post');
  }

  return data.createPost.post.id;
}

// ── Delete post ───────────────────────────────────────────────────────────────

const DELETE_POST_MUTATION = `
  mutation DeletePost($input: DeletePostInput!) {
    deletePost(input: $input) {
      ... on DeletePostSuccess { id }
      ... on MutationError { message }
    }
  }
`;

interface DeletePostResult {
  deletePost: { id?: string; message?: string };
}

/** Remove a queued post from Buffer so it never goes out. */
export async function deleteBufferPost(postId: string): Promise<void> {
  const data = await gql<DeletePostResult>(DELETE_POST_MUTATION, { input: { id: postId } });
  if (data.deletePost.message) {
    throw new Error(`Buffer refused delete: ${data.deletePost.message}`);
  }
}

// ── Get post status / metrics ─────────────────────────────────────────────────
// The current schema takes post(input: { id }) — the old post(id:) form errors,
// which made every status check come back 'unknown'.

const GET_POST_QUERY = `
  query GetPost($input: PostInput!) {
    post(input: $input) {
      id
      status
      sentAt
      externalLink
      metrics { type value }
    }
  }
`;

interface GetPostResult {
  post: {
    id: string;
    status: string;
    sentAt?: string;
    externalLink?: string | null;
    metrics?: { type: string; value: number }[] | null;
  } | null;
}

export type BufferPostStatus = 'sent' | 'scheduled' | 'sending' | 'draft' | 'error' | 'unknown';

export interface BufferPostInfo {
  status: BufferPostStatus;
  externalLink: string | null;
  /** metric type → value; Buffer refreshes these about once a day */
  metrics: Record<string, number>;
}

export async function getBufferPost(postId: string): Promise<BufferPostInfo> {
  const data = await gql<GetPostResult>(GET_POST_QUERY, { input: { id: postId } });
  const raw = data.post?.status?.toLowerCase() ?? 'unknown';
  const status: BufferPostStatus =
    raw === 'sent' ? 'sent'
    : raw === 'scheduled' ? 'scheduled'
    : raw === 'sending' ? 'sending'
    : raw === 'draft' || raw === 'needs_approval' ? 'draft'
    : raw === 'error' ? 'error'
    : 'unknown';
  const metrics: Record<string, number> = {};
  for (const m of data.post?.metrics ?? []) metrics[m.type] = m.value;
  return { status, externalLink: data.post?.externalLink ?? null, metrics };
}

export async function getBufferPostStatus(postId: string): Promise<BufferPostStatus> {
  try {
    return (await getBufferPost(postId)).status;
  } catch (err) {
    console.warn(`[buffer] status check failed for ${postId}:`, String(err));
    return 'unknown';
  }
}
