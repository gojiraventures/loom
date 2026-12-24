import { afterEach, describe, expect, it, vi } from 'vitest';

const result = vi.hoisted(() => ({ value: { data: null as unknown, error: null as unknown }, rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({
  createServerSupabaseClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => result.value }) }) }),
    rpc: result.rpc,
  }),
}));

import { switchOn } from './ops-switches';
import { getRunnableJobs } from './research/storage/jobs';

afterEach(() => { vi.clearAllMocks(); });

describe('ops switches', () => {
  it('reads an enabled switch as on', async () => {
    result.value = { data: { enabled: true }, error: null };
    expect(await switchOn('content_freeze')).toBe(true);
  });

  it('reads a lifted switch as off', async () => {
    result.value = { data: { enabled: false }, error: null };
    expect(await switchOn('research_queue_paused')).toBe(false);
  });

  it('fails closed when the row is missing', async () => {
    result.value = { data: null, error: null };
    expect(await switchOn('social_posting_paused')).toBe(true);
  });

  it('fails closed when the read errors (e.g. migration not applied yet)', async () => {
    result.value = { data: null, error: { message: 'relation "ops_switches" does not exist' } };
    expect(await switchOn('image_jobs_paused')).toBe(true);
  });

  it('a paused research queue hands out no jobs and never asks the database for them', async () => {
    result.value = { data: { enabled: true }, error: null };
    expect(await getRunnableJobs(10)).toEqual([]);
    expect(result.rpc).not.toHaveBeenCalled();
  });

  it('a running queue asks the database for jobs', async () => {
    result.value = { data: { enabled: false }, error: null };
    result.rpc.mockResolvedValue({ data: [{ id: 'j1' }], error: null });
    expect(await getRunnableJobs(10)).toEqual([{ id: 'j1' }]);
  });
});
