/**
 * The hourly check (Mike, 26 Dec): every live page must match the version Mike approved. The Vercel
 * cron calls release_watch_tick() every hour and the site sends the email (the key stays in Vercel).
 * The alert goes out the same hour on a mismatch, a broken log chain, a change to the lock, the lock
 * being off, or the check failing. Once a day a note goes out either way: no note means the check is down.
 */
export interface WatchRow { dossier_id: string | null; title: string; approved: string | null; live: string | null; problem: string }
export interface LockChange { at: string; actor: string; details: { command?: string; object?: string } }
export interface TickResult { mismatches: WatchRow[]; lock_changes: LockChange[]; lock_off?: string[]; log?: { entries: number; latest: string | null } }

const OWNER = 'Nothing in the app, scripts, background jobs or Muse can do this; it takes owner access to the database (the Supabase SQL editor, the postgres password, or Claude\'s connector).';

const logLine = (t: TickResult) => t.log ? `Release log: ${t.log.entries} entries, latest fingerprint ${t.log.latest ?? 'none'}.` : 'Release log: not read.';

/** The once-a-day note (Mike, 26 Dec): sent every day, whether or not anything is wrong. */
export function composeDaily(t: TickResult, checkedAt: string): { subject: string; text: string } {
  const alert = composeAlert(t, checkedAt);
  if (alert) return { subject: alert.subject.replace('Unraveled Truth alert:', 'Unraveled Truth daily check:'), text: alert.text };
  return { subject: 'Unraveled Truth daily check: all pages match', text: ['All pages match what you approved.', '', logLine(t), `Checked ${checkedAt}.`].join('\n') };
}

export function composeAlert(t: TickResult, checkedAt: string): { subject: string; text: string } | null {
  const rows = t.mismatches ?? [], locks = t.lock_changes ?? [], off = t.lock_off ?? [];
  if (!rows.length && !locks.length && !off.length) return null;
  const pages = rows.filter((r) => r.dossier_id), chain = rows.filter((r) => !r.dossier_id);
  const lines: string[] = [];
  if (pages.length) {
    lines.push(`${pages.length} live ${pages.length === 1 ? 'report does' : 'reports do'} not match what you approved:`, '');
    for (const r of pages) lines.push(`- ${r.title}: ${r.problem}.${r.approved ? ` Approved version ${r.approved.slice(0, 8)}, live version ${(r.live ?? 'none').slice(0, 8)}.` : ''}`);
    lines.push('', `${OWNER} Check the release log for when, and use "Undo" or "Hide" on the approval screen.`);
  }
  if (chain.length) {
    if (lines.length) lines.push('');
    lines.push(`The release log has been altered: ${chain.map((r) => r.problem).join('; ')}. ${OWNER}`);
  }
  if (locks.length) {
    if (lines.length) lines.push('');
    lines.push('Someone changed the lock itself:');
    for (const l of locks) lines.push(`- ${l.at}: ${l.details.command ?? 'change'} on ${l.details.object ?? '?'} (database user ${l.actor}).`);
  }
  if (off.length) {
    if (lines.length) lines.push('');
    lines.push(`The release lock is OFF on: ${off.join(', ')}. While it is off, jobs and scripts can change live reports without the gate. This alert repeats every hour until supabase/sql/017_release_lock_on.sql is run.`);
  }
  lines.push('', logLine(t), `Checked ${checkedAt}.`);
  const what = off.length ? 'the release lock is OFF'
    : pages.length ? `${pages.length} live ${pages.length === 1 ? 'page' : 'pages'} changed without your approval`
    : chain.length ? 'the release log was altered'
    : 'the release lock was changed';
  return { subject: `Unraveled Truth alert: ${what}`, text: lines.join('\n') };
}

export const ALERT_TO = 'mikeburnsinnovate@gmail.com';

/** PostgREST's answer when the function is not there yet: 017 has not been run. */
export const notInstalled = (msg: string) => /release_watch_tick/.test(msg) && /(could not find|does not exist|PGRST202|schema cache)/i.test(msg);

/**
 * One run: ask the database, email Mike if anything is wrong. If the database cannot be asked, that
 * is itself an alert. Before 017 is installed the hourly run stays quiet and the daily note says so.
 */
export async function runWatch(tick: () => Promise<TickResult>, send: (m: { subject: string; text: string }) => Promise<void>, now: Date, daily = false): Promise<{ alerted: boolean; subject?: string }> {
  const at = now.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  let alert: { subject: string; text: string } | null;
  try {
    const t = await tick();
    alert = daily ? composeDaily(t, at) : composeAlert(t, at);
  } catch (e) {
    const msg = (e as Error).message;
    if (notInstalled(msg)) {
      alert = daily ? { subject: 'Unraveled Truth daily check: the release lock is not installed yet', text: `The release lock (migration 017) is not on the database yet, so there is nothing to compare.\n\nChecked ${at}.` } : null;
    } else {
      alert = { subject: 'Unraveled Truth alert: the release check could not run',
        text: `The hourly check could not ask the database whether live pages match what you approved:\n\n${msg}\n\nUntil this works, a change made with owner access would not be noticed.\n\nChecked ${at}.` };
    }
  }
  if (!alert) return { alerted: false };
  await send(alert);
  return { alerted: true, subject: alert.subject };
}

/** The test alert Mike asked for (sent from Vercel, so it proves the site's email works). */
export function testAlert(now: Date): { subject: string; text: string } {
  const at = now.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  const a = composeAlert({ mismatches: [{ dossier_id: 'test', title: 'TEST report (not real)', approved: 'a6aedce8', live: '6754bbcb', problem: 'live page does not match the approved version' }],
    lock_changes: [], log: { entries: 0, latest: 'test-only' } }, at)!;
  return { subject: `[TEST, nothing is wrong] ${a.subject}`, text: `This is a test of the release-check alert, sent on request from the live site. Nothing has changed.\n\n----\n${a.text}` };
}
