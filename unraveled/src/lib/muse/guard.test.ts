import { expect, it } from 'vitest';
import { checkGenerationGuard } from './guard';

/**
 * Minimal stub of the supabase query builder for the two tables/paths the guard
 * uses. `latestFor` is the most-recent created_at for a topic; `todayTopics` is
 * the distinct topics generated today.
 */
function stub(latestISO: string | null, todayTopics: string[]) {
  return {
    from() {
      return {
        select() {
          return {
            // cooldown path: .eq().order().limit()
            eq() {
              return {
                order() {
                  return { limit: async () => ({ data: latestISO ? [{ created_at: latestISO }] : [] }) };
                },
              };
            },
            // daily-cap path: .gte()
            gte: async () => ({ data: todayTopics.map((t) => ({ topic: t })) }),
          };
        },
      };
    },
  } as never;
}

it('allows when no prior generation and under the cap', async () => {
  const r = await checkGenerationGuard(stub(null, []), 'alpha');
  expect(r.allowed).toBe(true);
});

it('blocks a re-generation inside the cooldown window', async () => {
  const twoMinAgo = new Date(Date.now() - 2 * 60_000).toISOString();
  const r = await checkGenerationGuard(stub(twoMinAgo, ['alpha']), 'alpha', { cooldownMinutes: 10 });
  expect(r.allowed).toBe(false);
  expect(r.reason).toMatch(/cooldown/i);
});

it('allows past the cooldown window', async () => {
  const hourAgo = new Date(Date.now() - 60 * 60_000).toISOString();
  const r = await checkGenerationGuard(stub(hourAgo, ['alpha']), 'alpha', { cooldownMinutes: 10 });
  expect(r.allowed).toBe(true);
});

it('blocks a NEW topic once the daily cap is hit', async () => {
  const r = await checkGenerationGuard(stub(null, ['a', 'b', 'c']), 'new-one', { dailyCap: 3 });
  expect(r.allowed).toBe(false);
  expect(r.reason).toMatch(/daily/i);
});

it('still allows re-generating a topic already counted today (cap not re-charged)', async () => {
  const r = await checkGenerationGuard(stub(null, ['a', 'b', 'c']), 'b', { dailyCap: 3 });
  expect(r.allowed).toBe(true);
});
