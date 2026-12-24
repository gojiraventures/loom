import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { postTweet, TweetRejected, uploadMedia } from '@/lib/external/x-api';
import { switchOn } from '@/lib/ops-switches';
import { deliverX } from './x-delivery';

vi.mock('@/lib/external/x-api', () => ({
  postTweet: vi.fn(), uploadMedia: vi.fn(), TweetRejected: class extends Error {},
}));
vi.mock('./published-posts', () => ({ recordPublishedPost: vi.fn() }));
vi.mock('@/lib/ops-switches', () => ({ switchOn: vi.fn(), PAUSED_MESSAGES: { social_posting_paused: 'Social posting is paused.' } }));
beforeEach(() => { vi.mocked(switchOn).mockResolvedValue(false); });
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

const piece = {
  id: 'p', platform: 'x', topic: 'example', text_content: 'Example', status: 'approved',
  supplementary: null, updated_at: '2026-12-15T00:00:00Z',
};
const design = { selected: true, variant_label: 'card', image_url: 'https://example.invalid/image' };

// Exercise the real Supabase query builder against an in-memory transport.
function setup(images: unknown = [], busy = false) {
  const writes: Record<string, unknown>[] = [];
  const db = createClient('https://example.invalid', 'fixture', {
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (init?.method === 'PATCH') {
        const claim = url.searchParams.get('supplementary->>x_sending') === 'is.null';
        if (claim && busy) return Response.json([]);
        writes.push(JSON.parse(String(init.body)));
        return Response.json(claim ? [{ id: 'p' }] : { id: 'p' });
      }
      if (url.pathname.endsWith('topic_dossiers')) return Response.json({ slug: 'example' });
      if (images === null) return Response.json({ message: 'failed' }, { status: 400 });
      return Response.json(images);
    } },
  });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('image')));
  return { db, writes };
}

it.each(['draft', 'rejected', 'published'])('blocks %s before claiming', async status => {
  const { db, writes } = setup();
  expect((await deliverX(db, { ...piece, status }, 'manual')).ok).toBe(false);
  expect(writes).toHaveLength(0);
});

it.each(['manual', 'scheduled'] as const)('holds %s posts on design and upload failures', async mode => {
  for (const images of [null, [design], [{ ...design, selected: false }], [{ ...design, image_url: '' }]]) {
    const { db, writes } = setup(images);
    vi.mocked(uploadMedia).mockRejectedValue(new Error('offline'));
    const result = await deliverX(db, { ...piece, status: 'scheduled' }, mode);
    expect(result.ok).toBe(false);
    expect(writes.at(-1)?.supplementary).toMatchObject({ post_attempts: 1 });
    expect(postTweet).not.toHaveBeenCalled();
  }
});

it('does not publish when another sender owns the post', async () => {
  const { db } = setup([], true);
  expect(await deliverX(db, piece, 'manual')).toMatchObject({ status: 409 });
  expect(postTweet).not.toHaveBeenCalled();
});

it('sends a text-only post when there are no designs', async () => {
  const { db, writes } = setup();
  vi.mocked(postTweet).mockResolvedValue({ id: '1', text: 'Example' });
  expect(await deliverX(db, piece, 'manual')).toMatchObject({ ok: true, had_image: false });
  expect(writes.at(-1)?.status).toBe('published');
  expect(uploadMedia).not.toHaveBeenCalled();
});

it('resumes a partial manual thread via cron without resending its image or first tweet', async () => {
  const { db, writes } = setup([design]);
  vi.mocked(uploadMedia).mockResolvedValue('img');
  vi.mocked(postTweet).mockResolvedValueOnce({ id: '1', text: 'First' })
    .mockRejectedValueOnce(new TweetRejected('rate limited'))
    .mockResolvedValueOnce({ id: '2', text: 'Second' });
  const thread = { ...piece, content_type: 'launch_thread', supplementary: { posts: ['First', 'Second'] } };
  expect((await deliverX(db, thread, 'manual')).ok).toBe(false);
  expect(postTweet).toHaveBeenNthCalledWith(1, 'First', { mediaIds: ['img'] });
  const supplementary = writes.at(-1)?.supplementary as Record<string, unknown>;
  expect(supplementary.posted_tweet_ids).toEqual(['1']);
  expect(await deliverX(db, { ...thread, supplementary }, 'manual')).toMatchObject({ status: 409 });
  expect(await deliverX(db, { ...thread, supplementary, status: 'scheduled' }, 'scheduled'))
    .toMatchObject({ ok: true, tweet_ids: ['1', '2'] });
  expect(postTweet).toHaveBeenLastCalledWith('Second', { replyToId: '1' });
  expect(uploadMedia).toHaveBeenCalledTimes(1);
});

it('blocks automatic replay when X may have accepted a request', async () => {
  const { db, writes } = setup();
  vi.mocked(postTweet).mockRejectedValue(new Error('timeout'));
  expect((await deliverX(db, piece, 'manual')).ok).toBe(false);
  const supplementary = writes.at(-1)?.supplementary as Record<string, unknown>;
  expect(supplementary.x_sending).toBeTruthy();
  expect(await deliverX(db, { ...piece, supplementary }, 'manual')).toMatchObject({ status: 409 });
  expect(postTweet).toHaveBeenCalledTimes(1);
});

it('sends nothing while social posting is paused', async () => {
  vi.mocked(switchOn).mockResolvedValue(true);
  const { db, writes } = setup();
  const result = await deliverX(db, piece, 'manual');
  expect(result).toMatchObject({ ok: false, status: 423, error: 'Social posting is paused.' });
  expect(postTweet).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
});
