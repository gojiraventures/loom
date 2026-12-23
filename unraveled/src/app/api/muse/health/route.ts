/**
 * GET /api/muse/health — Muse proves the connection.
 * Secret check only; no data. 503 if the API isn't configured, 401 if the bearer
 * is missing/wrong, else { ok, version }.
 */
import { NextRequest, NextResponse } from 'next/server';
import { museAuthError } from '@/lib/muse/auth';
import { MUSE_SPEC_VERSION } from '@/lib/muse/spec';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;
  return NextResponse.json({ ok: true, version: MUSE_SPEC_VERSION });
}
