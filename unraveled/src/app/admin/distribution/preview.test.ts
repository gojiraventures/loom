import { expect, it } from 'vitest';
import { planXPosts } from '@/lib/social/x-delivery';
const piece = {
  id: '1',
  topic: 'Example',
  platform: 'x',
  text_content: 'Intro',
  supplementary: { posts: ['Intro', 'Details'] },
};
it('previews different manual and scheduled formats', () => {
  expect(planXPosts(piece, 'manual')).toEqual(['Intro', 'Details']);
  expect(planXPosts(piece, 'scheduled')).toHaveLength(1);
  expect(planXPosts(piece, 'scheduled')[0]).toContain('/topics/example');
});
it('preserves a pending thread and rejects blank saved text', () => {
  const pending = (text: string) => ({ ...piece, supplementary: { x_pending_posts: [text] } });
  expect(planXPosts(pending('Remaining'), 'scheduled')).toEqual(['Remaining']);
  expect(() => planXPosts(pending(''), 'manual')).toThrow();
});
