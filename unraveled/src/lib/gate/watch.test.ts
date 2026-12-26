import { describe, expect, it } from 'vitest';
import { composeAlert, runWatch } from './watch';

const quiet = { mismatches: [], lock_changes: [], stale: [] };
const now = new Date('2026-12-26T18:05:00Z');

describe('the hourly release check', () => {
  it('sends nothing when every live page matches what Mike approved', async () => {
    const sent: string[] = [];
    expect(await runWatch(async () => quiet, async (m) => { sent.push(m.subject); }, now)).toEqual({ alerted: false });
    expect(sent).toEqual([]);
  });
  it('emails when the database cannot be asked: the check has stopped running', async () => {
    const sent: string[] = [];
    await runWatch(async () => { throw new Error('function release_watch_tick does not exist'); }, async (m) => { sent.push(m.subject); }, now);
    expect(sent).toEqual(['Unraveled Truth alert: the release check could not run']);
  });
  it('fails loudly when the email itself cannot be sent', async () => {
    await expect(runWatch(async () => ({ ...quiet, stale: [{ source: 'pg_cron', last_at: null }] }), async () => { throw new Error('alert email failed'); }, now)).rejects.toThrow(/alert email failed/);
  });
  it('names a broken log and a change to the lock', () => {
    const a = composeAlert({ mismatches: [{ dossier_id: null, title: 'release log', approved: null, live: null, problem: 'log chain broken at entry 7' }],
      lock_changes: [{ at: '2026-12-26 17:40', actor: 'postgres', details: { command: 'ALTER TABLE', object: 'public.topic_dossiers' } }], stale: [] }, 'now');
    expect(a?.subject).toBe('Unraveled Truth alert: the release log was altered');
    expect(a?.text).toContain('ALTER TABLE on public.topic_dossiers (database user postgres)');
  });
});
