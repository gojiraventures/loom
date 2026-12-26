/**
 * GET /api/cron/release-watch — the hourly release check (Mike, 26 Dec).
 *
 * Asks the database whether every live page matches the version Mike approved, whether the release
 * log is intact, and whether the lock was changed or switched off. Emails Mike the same hour if
 * anything is wrong, including when the database cannot be asked at all. With ?daily=1 (once a day)
 * it always emails: the number of log entries, the latest fingerprint and "all pages match" or what
 * doesn't. With ?test=1 it sends one test alert.
 */
import { NextRequest, NextResponse } from 'next/server';
import { Resend } from 'resend';
import { createServerSupabaseClient } from '@/lib/supabase';
import { ALERT_TO, runWatch, testAlert, type TickResult } from '@/lib/gate/watch';

export const dynamic = 'force-dynamic';

const FROM = 'UnraveledTruth <team@research.unraveledtruth.com>';

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const tick = async () => {
    const { data, error } = await createServerSupabaseClient().rpc('release_watch_tick');
    if (error) throw new Error(error.message);
    return data as TickResult;
  };
  const send = async (m: { subject: string; text: string }) => {
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: FROM, to: ALERT_TO, subject: m.subject, text: m.text });
    if (error) throw new Error(`alert email failed: ${error.message}`);
  };
  try {
    if (req.nextUrl.searchParams.get('test') === '1') { await send(testAlert(new Date())); return NextResponse.json({ ok: true, sent: 'test', to: ALERT_TO }); }
    return NextResponse.json({ ok: true, ...(await runWatch(tick, send, new Date(), req.nextUrl.searchParams.get('daily') === '1')) });
  } catch (e) {
    console.error('[release-watch]', (e as Error).message);
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }
}
