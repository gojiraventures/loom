import { describe, expect, it } from 'vitest';
import {
  dedupePieces,
  jaccard,
  machineryTerms,
  pieceText,
  repetitionReport,
  tokenSet,
  type PieceLike,
} from './repetition';

function piece(p: Partial<PieceLike> & { platform: string; text_content: string }): PieceLike {
  return { content_type: p.content_type ?? 'standalone_surprise', supplementary: p.supplementary ?? null, ...p };
}

describe('tokenSet / jaccard', () => {
  it('drops stopwords, urls and punctuation', () => {
    const s = tokenSet('The telescope is at https://x.com/y, on Mount Graham!');
    expect(s.has('the')).toBe(false);
    expect(s.has('telescope')).toBe(true);
    expect(s.has('graham')).toBe(true);
    expect([...s].some((w) => w.includes('http'))).toBe(false);
  });

  it('is 1 for identical content and lower for divergent', () => {
    const a = tokenSet('Vatican telescope named LUCIFER sits on sacred Apache land');
    expect(jaccard(a, a)).toBe(1);
    const b = tokenSet('A medieval monastery calendar predates Newton by centuries');
    expect(jaccard(a, b)).toBeLessThan(0.2);
  });
});

describe('dedupePieces', () => {
  it('drops a near-duplicate on the same platform, keeps the first', () => {
    const pieces = [
      piece({ platform: 'x', text_content: 'The Vatican telescope on Mount Graham is named LUCIFER.' }),
      piece({ platform: 'x', text_content: 'On Mount Graham the Vatican telescope is named LUCIFER.' }),
    ];
    const { kept, dropped } = dedupePieces(pieces, 0.6);
    expect(kept).toHaveLength(1);
    expect(dropped).toHaveLength(1);
    expect(kept[0].text_content).toContain('The Vatican telescope');
  });

  it('keeps the SAME fact across different platforms (launch set is intentional)', () => {
    const pieces = [
      piece({ platform: 'x', text_content: 'The Vatican telescope on Mount Graham is named LUCIFER.' }),
      piece({ platform: 'instagram', text_content: 'The Vatican telescope on Mount Graham is named LUCIFER.' }),
      piece({ platform: 'facebook', text_content: 'The Vatican telescope on Mount Graham is named LUCIFER.' }),
    ];
    expect(dedupePieces(pieces, 0.6).kept).toHaveLength(3);
  });

  it('keeps genuinely different pieces on the same platform', () => {
    const pieces = [
      piece({ platform: 'x', text_content: 'The Vatican telescope on Mount Graham is named LUCIFER.' }),
      piece({ platform: 'x', text_content: 'A Jesuit astronomer argued the church never truly opposed Galileo.' }),
    ];
    expect(dedupePieces(pieces, 0.6).kept).toHaveLength(2);
  });

  it('reads thread posts and slide bodies, not just text_content', () => {
    const text = 'The calendar reform predated Newton by three full centuries indeed.';
    const pieces = [
      piece({ platform: 'instagram', text_content: 'caption', supplementary: { slides: [{ header: 'A', body: text }] } }),
      piece({ platform: 'instagram', text_content: 'caption', supplementary: { posts: [text] } }),
    ];
    // Same body text surfaced through different supplementary shapes → near-dup.
    expect(dedupePieces(pieces, 0.6).dropped).toHaveLength(1);
  });
});

describe('machineryTerms', () => {
  it('flags score, /100 and internal-process words', () => {
    expect(machineryTerms('Why the score is 42/100 after the pipeline ran')).toEqual(
      expect.arrayContaining(['score', '42/100', 'pipeline']),
    );
  });
  it('is clean on normal editorial copy', () => {
    expect(machineryTerms('A Jesuit telescope on sacred Apache land raises old questions.')).toEqual([]);
  });
});

describe('repetitionReport', () => {
  it('flags fact overuse, hook collisions, entity overuse and machinery', () => {
    const pieces = [
      { platform: 'x', content_type: 'a', text_content: 'one', supplementary: null, fact_ids: ['f1'], hook_fact_id: 'f1', entities: [{ name: 'Mount Graham' }] },
      { platform: 'x', content_type: 'b', text_content: 'two', supplementary: null, fact_ids: ['f1'], hook_fact_id: 'f1', entities: [{ name: 'Mount Graham' }] },
      { platform: 'x', content_type: 'c', text_content: 'three', supplementary: null, fact_ids: ['f1'], hook_fact_id: 'f2', entities: [{ name: 'Mount Graham' }] },
      { platform: 'x', content_type: 'd', text_content: 'score 10/100', supplementary: null, fact_ids: ['f2'], hook_fact_id: 'f3', entities: [{ name: 'Mount Graham' }] },
    ];
    const r = repetitionReport(pieces, 2);
    expect(r.dropped_near_duplicates).toBe(2);
    expect(r.fact_overuse).toContain('f1'); // 3 uses > 2
    expect(r.hook_collisions).toContain('f1'); // opens 2 pieces
    expect(r.entity_overuse).toContain('mount graham'); // subject of 4 > 3
    expect(r.machinery_flags.map((f) => f.content_type)).toContain('d');
  });

  it('is clean when the pack respects the budget', () => {
    const pieces = [
      { platform: 'x', content_type: 'a', text_content: 'one', supplementary: null, fact_ids: ['f1'], hook_fact_id: 'f1' },
      { platform: 'x', content_type: 'b', text_content: 'two', supplementary: null, fact_ids: ['f2'], hook_fact_id: 'f2' },
    ];
    const r = repetitionReport(pieces, 0);
    expect(r.fact_overuse).toEqual([]);
    expect(r.hook_collisions).toEqual([]);
    expect(r.entity_overuse).toEqual([]);
    expect(r.machinery_flags).toEqual([]);
  });
});

describe('pieceText', () => {
  it('concatenates caption, posts and slides', () => {
    const t = pieceText({
      platform: 'instagram',
      content_type: 'quote_card',
      text_content: 'pullquote',
      supplementary: { caption: 'the caption', posts: ['p1'], slides: [{ header: 'H', body: 'B' }] },
    });
    expect(t).toContain('pullquote');
    expect(t).toContain('the caption');
    expect(t).toContain('p1');
    expect(t).toContain('H');
    expect(t).toContain('B');
  });
});
