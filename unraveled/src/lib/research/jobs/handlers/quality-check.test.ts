import { beforeEach, describe, expect, it, vi } from 'vitest';

const { update, logSessionError, state } = vi.hoisted(() => ({
  update: vi.fn(),
  logSessionError: vi.fn(async (..._a: unknown[]) => undefined),
  state: { qa: null as unknown as { done: boolean; passed: boolean; inconclusive?: boolean; remaining: { path: string; issue: string; severity: string }[]; log: unknown[] } },
}));

vi.mock('@/lib/research/qa/dossier-qa', () => ({ runQaRound: vi.fn(async () => state.qa) }));
vi.mock('@/lib/research/storage/jobs', () => ({ createJobs: vi.fn(async () => []) }));
vi.mock('@/lib/research/storage/sessions', () => ({ logSessionError: (...a: unknown[]) => logSessionError(...a) }));
vi.mock('@/lib/supabase', () => ({
  createServerSupabaseClient: () => ({ from: () => ({ update: (...a: unknown[]) => { update(...a); return { eq: () => ({ eq: () => ({ select: async () => ({ data: [{ topic: 't' }] }) }) }) }; } }) }),
}));

import { handleQualityCheck } from './quality-check';

const job = { id: 'j1', session_id: 's1', params: { topic: 'the-great-flood', round: 6, max_rounds: 6 } } as never;

describe('quality check never takes a live report offline (Mike, 28 Dec)', () => {
  beforeEach(() => { update.mockClear(); logSessionError.mockClear(); });

  it('a failed check on a live report changes nothing and asks for Mike\'s review instead', async () => {
    state.qa = { done: true, passed: false, remaining: [{ path: 'skeptic_case', issue: 'unsupported date', severity: 'high' }], log: [] };
    const r = await handleQualityCheck(job);
    expect(update).not.toHaveBeenCalled();
    expect(r.unpublished).toBe(false);
    expect(r.needs_review).toBe(true);
    expect(logSessionError).toHaveBeenCalledWith('s1', expect.stringMatching(/Needs Mike's review.*left live.*unsupported date/));
  });

  it('a passing check also changes nothing', async () => {
    state.qa = { done: true, passed: true, remaining: [], log: [] };
    const r = await handleQualityCheck(job);
    expect(update).not.toHaveBeenCalled();
    expect(r.needs_review).toBe(false);
  });

  it('the handler has no code path that sets published', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync('src/lib/research/jobs/handlers/quality-check.ts', 'utf8');
    expect(src).not.toMatch(/\bpublished\s*:\s*false/);
    expect(src).not.toMatch(/\.update\(/);
  });
});
