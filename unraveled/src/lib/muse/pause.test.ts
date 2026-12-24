import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

const sw = vi.hoisted(() => ({ on: true }));
vi.mock('@/lib/ops-switches', () => ({
  switchOn: async () => sw.on,
  PAUSED_MESSAGES: { social_posting_paused: 'Social posting is paused.' },
}));

import { musePausedError } from './auth';

afterEach(() => { sw.on = true; });

// Bug, 24 Dec 2026: two Enoch pieces went out on X and Instagram through Muse
// while social_posting_paused was on, because the pause only covered our own
// X/Buffer clients.
it('refuses with 423 and pass:false while social posting is paused', async () => {
  const res = await musePausedError();
  expect(res?.status).toBe(423);
  expect(await res?.json()).toMatchObject({ paused: true, pass: false });
});

it('lets Muse through when the pause is lifted', async () => {
  sw.on = false;
  expect(await musePausedError()).toBeNull();
});

it('every Muse route that hands out content or approves a render checks the pause', () => {
  const dir = join(__dirname, '../../app/api/muse');
  const open = new Set(['health', 'spec', 'posted']);
  for (const route of readdirSync(dir)) {
    if (open.has(route)) continue;
    const src = readFileSync(join(dir, route, 'route.ts'), 'utf8');
    expect(src, `/api/muse/${route}`).toMatch(/await musePausedError\(\)/);
  }
});
