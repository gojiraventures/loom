import { describe, expect, it } from 'vitest';
import { checkPairs, checkSupport } from './checker';

// Mike, 27 Dec: when the checker skips a claim, that claim is asked again on its own, up to two more
// times. If there is still no answer it blocks as "not checked", never as false.
const SRC = { n: 1, title: 'A source' };
const TEXT = 'The bridge opened in 1932. The river is wide.';
const claims = [
  { id: '1', claim: 'The bridge opened in 1932.', passages: ['The bridge opened in 1932.'] },
  { id: '2', claim: 'The river is narrow.', passages: ['The river is wide.'] },
];
const support = (ids: string[]) => JSON.stringify({ identity: 'match', claims: ids.map((id) => ({ id, verdict: 'not_supported', reason: `answer for ${id}` })) });
const alone = (user: string) => user.includes('--- claim 1:') !== user.includes('--- claim 2:');

describe('a claim the checker skips (Mike, 27 Dec)', () => {
  it('is asked again on its own and its answer is used', async () => {
    const asked: string[] = [];
    const ask = async (_s: string, user: string) => {
      asked.push(user);
      if (!alone(user)) return support(['1']); // the batch skips claim 2
      return asked.filter(alone).length === 1 ? support([]) : support(['2']); // skipped again once, then answered
    };
    const res = await checkSupport(ask, SRC, TEXT, claims, TEXT);
    expect(res.claims.find((c) => c.id === '2')).toMatchObject({ verdict: 'not_supported', reason: 'answer for 2' });
    expect(asked.filter(alone).every((u) => u.includes('--- claim 2:'))).toBe(true);
    expect(asked.filter(alone)).toHaveLength(2);
  });

  it('after two more tries on its own it blocks as "not checked", never as false', async () => {
    const asked: string[] = [];
    const ask = async (_s: string, user: string) => { asked.push(user); return support(alone(user) ? [] : ['1']); };
    const res = await checkSupport(ask, SRC, TEXT, claims, TEXT);
    const c2 = res.claims.find((c) => c.id === '2')!;
    expect(c2.verdict).toBe('unsure');
    expect(c2.reason).toMatch(/^not checked/);
    expect(asked.filter(alone)).toHaveLength(2);
    expect(res.claims.find((c) => c.id === '1')?.verdict).toBe('not_supported');
  });

  it('a failed retry call counts as no answer and is tried again', async () => {
    let solo = 0;
    const ask = async (_s: string, user: string) => {
      if (!alone(user)) return support(['1']);
      if (++solo === 1) throw new Error('network');
      return support(['2']);
    };
    const res = await checkSupport(ask, SRC, TEXT, claims, TEXT);
    expect(res.claims.find((c) => c.id === '2')?.reason).toBe('answer for 2');
  });

  it('applies to headings and pull quotes too', async () => {
    const pairs = [
      { id: 'a', kind: 'heading' as const, short: 'Bridge opened in 1932', body: 'The bridge opened in 1932.' },
      { id: 'b', kind: 'heading' as const, short: 'A narrow river', body: 'The river is wide.' },
    ];
    let soloB = 0;
    const ask = async (_s: string, user: string) => {
      const hasA = user.includes('=== item a'), hasB = user.includes('=== item b');
      if (hasA && hasB) return JSON.stringify({ items: [{ id: 'a', verdict: 'matches', reason: '' }] });
      soloB++;
      return JSON.stringify({ items: [] });
    };
    const res = await checkPairs(ask, pairs);
    expect(soloB).toBe(2);
    expect(res.find((p) => p.id === 'b')).toMatchObject({ verdict: 'unsure' });
    expect(res.find((p) => p.id === 'b')?.reason).toMatch(/^not checked/);
  });
});
