/**
 * GET /api/admin/jobs[?status=...]
 *
 * Returns research jobs for the admin Jobs tab.
 * Ordered by created_at DESC, capped at 500 rows.
 * With ?status=, returns only the light columns of jobs in that status
 * (used for counts, e.g. Command Center's awaiting-approval badge).
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

export async function GET(req: NextRequest) {
  const status = req.nextUrl.searchParams.get('status');
  const supabase = createServerSupabaseClient();
  let query = supabase
    .from('research_jobs')
    .select(status ? 'id, session_id, job_type, status' : '*')
    .order('created_at', { ascending: false })
    .limit(500);
  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ jobs: data ?? [] });
}
