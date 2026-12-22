/**
 * Auth for the scoped Muse connector API (`/api/muse/*`).
 *
 * Muse is a trusted single operator, server-to-server, authenticated by one
 * bearer secret (`MUSE_API_SECRET`, server-only Vercel env). This is NEVER the
 * admin script secret and never the Supabase service-role key — the Muse surface
 * is read + trigger only (see the plan), so its secret unlocks nothing an admin
 * secret would.
 *
 *   Missing env var   → 503 (the API isn't configured; fail loud, not open)
 *   Wrong/no bearer   → 401
 *   Correct bearer    → pass
 *
 * The compare is constant-time so the secret can't be recovered by timing.
 */
import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';

export type MuseAuthResult = { ok: true } | { ok: false; status: 401 | 503 };

export function checkMuseAuth(req: Request): MuseAuthResult {
  const secret = process.env.MUSE_API_SECRET;
  if (!secret) return { ok: false, status: 503 };

  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  const provided = match?.[1] ?? '';

  const a = Buffer.from(provided);
  const b = Buffer.from(secret);
  const ok = a.length === b.length && timingSafeEqual(a, b);
  return ok ? { ok: true } : { ok: false, status: 401 };
}

/**
 * Guard for route handlers: returns a NextResponse to return immediately when
 * auth fails, or null when the caller is authorized.
 *
 *   const denied = museAuthError(req); if (denied) return denied;
 */
export function museAuthError(req: Request): NextResponse | null {
  const result = checkMuseAuth(req);
  if (result.ok) return null;
  return result.status === 503
    ? NextResponse.json({ error: 'Muse API is not configured' }, { status: 503 })
    : NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
}
