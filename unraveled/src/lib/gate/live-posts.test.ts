import { describe, expect, it } from 'vitest';
import { postsRepeatingRemoved, removedSentences } from './live-posts';

describe('live posts that repeat removed claims (Mike, 25 Dec)', () => {
  const before = ['If flood myths were universal human psychology, Sub-Saharan Africa should have them; it largely does not. Flood stories are common.'];
  const after = ['Flood stories are common.'];
  const removed = removedSentences(before, after);

  it('finds the removed sentence', () => {
    expect(removed).toHaveLength(1);
  });
  it('Great Flood: a published post repeating the Sub-Saharan claim is found, with its link', () => {
    const hits = postsRepeatingRemoved(removed, [{ id: 'c7fb726b', platform: 'x', url: 'https://x.com/i/web/status/2046710666782748733', text: 'If flood myths were universal psychology, Sub-Saharan Africa should have them. Great rivers. Monsoons.' }]);
    expect(hits.map((h) => h.url)).toEqual(['https://x.com/i/web/status/2046710666782748733']);
  });
  it('a post with a score is found even if it repeats nothing', () => {
    expect(postsRepeatingRemoved(removed, [{ id: 'e9d1ede4', platform: 'x', url: null, text: 'Flood convergence scores 90/100 across 24 traditions.' }])[0].reason).toMatch(/score/);
  });
  it('an unrelated post is not flagged', () => {
    expect(postsRepeatingRemoved(removed, [{ id: 'x', platform: 'x', url: null, text: 'Vedic tradition: a small fish asks Manu for protection.' }])).toEqual([]);
  });
});
