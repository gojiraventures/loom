/**
 * POST /api/admin/release-watch-test — sends one test alert to Mike, from the live site, through the
 * same sender as the hourly check (Mike, 26 Dec: "Send a real test alert to my inbox"). Admin only.
 * If this fails, the newsletter and feedback emails are failing too: same key, same sender.
 */
import { NextResponse } from 'next/server';
import { Resend } from 'resend';
import { requireAdmin } from '@/lib/auth';
import { ALERT_TO, testAlert } from '@/lib/gate/watch';

export const dynamic = 'force-dynamic';

export async function POST() {
  const { error: denied } = await requireAdmin();
  if (denied) return denied;
  const m = testAlert(new Date());
  const { data, error } = await new Resend(process.env.RESEND_API_KEY).emails.send({ from: 'UnraveledTruth <team@research.unraveledtruth.com>', to: ALERT_TO, subject: m.subject, text: m.text });
  if (error) return NextResponse.json({ ok: false, to: ALERT_TO, error: error.message }, { status: 502 });
  return NextResponse.json({ ok: true, to: ALERT_TO, id: data?.id });
}
