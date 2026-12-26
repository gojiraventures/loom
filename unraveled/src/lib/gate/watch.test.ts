import { describe, expect, it } from 'vitest';
import { composeAlert, runWatch } from './watch';

const quiet = { mismatches: [], lock_changes: [] };
const now = new Date('2026-12-26T18:05:00Z');

describe('the hourly release check', () => {
  it('sends nothing when every live page matches what Mike approved', async () => {
    const sent: string[] = [];
    expect(await runWatch(async () => quiet, async (m) => { sent.push(m.subject); }, now)).toEqual({ alerted: false });
    expect(sent).toEqual([]);
  });
  it('emails when the database cannot be asked: the check has stopped running', async () => {
    const sent: string[] = [];
    await runWatch(async () => { throw new Error('connection refused'); }, async (m) => { sent.push(m.subject); }, now);
    expect(sent).toEqual(['Unraveled Truth alert: the release check could not run']);
  });
  it('fails loudly when the email itself cannot be sent', async () => {
    await expect(runWatch(async () => ({ ...quiet, lock_off: ['people'] }), async () => { throw new Error('alert email failed'); }, now)).rejects.toThrow(/alert email failed/);
  });
  it('stays quiet hourly before the lock is installed; the daily note says it is not installed', async () => {
    const sent: string[] = [];
    const missing = async () => { throw new Error('Could not find the function public.release_watch_tick without parameters in the schema cache'); };
    expect(await runWatch(missing, async (m) => { sent.push(m.subject); }, now)).toEqual({ alerted: false });
    await runWatch(missing, async (m) => { sent.push(m.subject); }, now, true);
    expect(sent).toEqual(['Unraveled Truth daily check: the release lock is not installed yet']);
  });
  it('says loudly when the lock is off', () => {
    expect(composeAlert({ ...quiet, lock_off: ['people', 'topic_dossiers'] }, 'now')?.subject).toBe('Unraveled Truth alert: the release lock is OFF');
  });
  it('names a broken log and a change to the lock', () => {
    const a = composeAlert({ mismatches: [{ dossier_id: null, title: 'release log', approved: null, live: null, problem: 'log chain broken at entry 7' }],
      lock_changes: [{ at: '2026-12-26 17:40', actor: 'postgres', details: { command: 'ALTER TABLE', object: 'public.topic_dossiers' } }] }, 'now');
    expect(a?.subject).toBe('Unraveled Truth alert: the release log was altered');
    expect(a?.text).toContain('ALTER TABLE on public.topic_dossiers (database user postgres)');
  });
});

describe('the daily note', () => {
  const log = { entries: 41, latest: '9f2c0a7e51d4b3c8a6e0f1d2c3b4a596' };
  it('says all pages match, with the log count and latest fingerprint', async () => {
    const sent: { subject: string; text: string }[] = [];
    await runWatch(async () => ({ mismatches: [], lock_changes: [], log }), async (m) => { sent.push(m); }, new Date('2026-12-27T14:00:00Z'), true);
    expect(sent[0].subject).toBe('Unraveled Truth daily check: all pages match');
    expect(sent[0].text).toContain('Release log: 41 entries, latest fingerprint 9f2c0a7e51d4b3c8a6e0f1d2c3b4a596.');
  });
  it('every alert carries the latest fingerprint too', () => {
    const a = composeAlert({ mismatches: [], lock_changes: [], lock_off: ['people'], log }, 'now');
    expect(a?.text).toContain('latest fingerprint 9f2c0a7e51d4b3c8a6e0f1d2c3b4a596');
  });
});
