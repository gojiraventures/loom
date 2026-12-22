/**
 * GET  /api/admin/health/citations  — list unreviewed citation blocks
 * POST /api/admin/health/citations  — mark a citation as reviewed
 */
import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';

export const dynamic = 'force-dynamic';

export async function GET() {
  const { error: authError } = await requireAdmin();
  if (authError) return authError;

  const supabase = createServerSupabaseClient();

  const { data, count, error } = await supabase
    .from('citation_review_queue')
    .select('*', { count: 'exact' })
    .eq('reviewed', false)
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ items: data ?? [], total: count });
}

export async function POST(req: Request) {
  const { error, user } = await requireAdmin();
  if (error) return error;
  const { id, action, reviewer_note, previous } = await req.json().catch(() => ({}));
  const note = typeof reviewer_note === 'string' ? reviewer_note.trim() : '';
  const reopen = action === 'Reopen';
  if (
    !id ||
    !['Reopen', 'Ignore with reason', 'Save evidence', 'Confirm support'].includes(action) ||
    (!reopen && !note) ||
    note.length > 3000
  )
    return NextResponse.json({ error: 'A valid action and reason are required.' }, { status: 400 });
  const now = new Date().toISOString();
  const label =
    action === 'Ignore with reason'
      ? 'ignored-with-reason'
      : action === 'Confirm support'
        ? 'resolved'
        : action;
  const reviewed = !reopen && action !== 'Save evidence';
  const entry = [label, now, user?.id, note].filter(Boolean).join(' · ');
  let query = createServerSupabaseClient()
    .from('citation_review_queue')
    .update({
      reviewed,
      reviewed_at: reviewed ? now : null,
      reviewer_note: entry + (previous ? '\n' + previous : ''),
    })
    .eq('id', id)
    .eq('reviewed', reopen);
  query = previous == null ? query.is('reviewer_note', null) : query.eq('reviewer_note', previous);
  if (action === 'Confirm support') query = query.eq('resolution_status', 'resolved');
  const { data, error: failure } = await query.select('id').maybeSingle();
  if (failure || !data)
    return NextResponse.json({ error: 'Decision not saved. Refresh and retry.' }, { status: 409 });
  return NextResponse.json({ ok: true });
}
