/**
 * The hourly check (Mike, 26 Dec): every live page must match the version Mike approved. Two
 * watchers, the Vercel cron and pg_cron inside the database, each call release_watch_tick() every
 * hour and watch each other. The alert goes out the same hour on a mismatch, a broken log chain,
 * a change to the lock itself, or when the other watcher has stopped running.
 */
export interface WatchRow { dossier_id: string | null; title: string; approved: string | null; live: string | null; problem: string }
export interface LockChange { at: string; actor: string; details: { command?: string; object?: string } }
export interface TickResult { mismatches: WatchRow[]; lock_changes: LockChange[]; stale: { source: string; last_at: string | null }[] }

export const HEARTBEAT_STALE_MINUTES = 75;

const OWNER = 'Nothing in the app, scripts, background jobs or Muse can do this; it takes owner access to the database (the Supabase SQL editor, the postgres password, or Claude\'s connector).';

export function composeAlert(t: TickResult, checkedAt: string): { subject: string; text: string } | null {
  const rows = t.mismatches ?? [], locks = t.lock_changes ?? [], stale = t.stale ?? [];
  if (!rows.length && !locks.length && !stale.length) return null;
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
  if (stale.length) {
    if (lines.length) lines.push('');
    lines.push('A watcher has stopped running:');
    for (const w of stale) lines.push(`- ${w.source}: last ran ${w.last_at ?? 'never'}.`);
  }
  lines.push('', `Checked ${checkedAt}.`);
  const what = pages.length ? `${pages.length} live ${pages.length === 1 ? 'page' : 'pages'} changed without your approval`
    : chain.length ? 'the release log was altered'
    : locks.length ? 'the release lock was changed'
    : 'the release check has stopped running';
  return { subject: `Unraveled Truth alert: ${what}`, text: lines.join('\n') };
}

export const ALERT_TO = 'mikeburnsinnovate@gmail.com';

/**
 * One hourly run: ask the database, email Mike if anything is wrong. If the database cannot be
 * asked, that is itself an alert: the check has stopped running.
 */
export async function runWatch(tick: () => Promise<TickResult>, send: (m: { subject: string; text: string }) => Promise<void>, now: Date): Promise<{ alerted: boolean; subject?: string }> {
  const at = now.toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
  let alert: { subject: string; text: string } | null;
  try {
    alert = composeAlert(await tick(), at);
  } catch (e) {
    alert = { subject: 'Unraveled Truth alert: the release check could not run',
      text: `The hourly check could not ask the database whether live pages match what you approved:\n\n${(e as Error).message}\n\nUntil this works, a change made with owner access would not be noticed.\n\nChecked ${at}.` };
  }
  if (!alert) return { alerted: false };
  await send(alert);
  return { alerted: true, subject: alert.subject };
}
