import { NextResponse } from 'next/server';
import { createSessionSupabaseClient } from '@/lib/supabase-session';

export const ADMIN_EMAILS = new Set(['mikeburnsinnovate@gmail.com', 'mike@xfuel.ai']);

/** True when the current visitor is a signed-in admin. For server components. */
export async function isAdminViewer(): Promise<boolean> {
  const session = await createSessionSupabaseClient();
  const { data: { user } } = await session.auth.getUser();
  return Boolean(user?.email && ADMIN_EMAILS.has(user.email));
}

/**
 * Public profile visibility. needs_review stays public because the entity
 * linker links those names from published dossiers; drafts and archived
 * profiles are admin-only previews.
 */
export function isPubliclyVisible(status: string | null | undefined): boolean {
  return status === 'published' || status === 'needs_review';
}

/**
 * Call at the top of every /api/admin/* handler.
 * Returns the verified user or a 401/403 NextResponse.
 */
export async function requireAdmin(): Promise<
  { user: Awaited<ReturnType<Awaited<ReturnType<typeof createSessionSupabaseClient>>['auth']['getUser']>>['data']['user']; error: null } |
  { user: null; error: NextResponse }
> {
  const session = await createSessionSupabaseClient();
  const { data: { user } } = await session.auth.getUser();

  if (!user) {
    return { user: null, error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  }
  if (!user.email || !ADMIN_EMAILS.has(user.email)) {
    return { user: null, error: NextResponse.json({ error: 'Forbidden' }, { status: 403 }) };
  }
  return { user, error: null };
}
