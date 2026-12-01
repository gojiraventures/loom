/**
 * POST /api/admin/dossier/qa   { topic }
 *
 * Queues the QA loop for a dossier as quality_check jobs (one per round, run
 * by the job tick in the cloud). The verdict lands in editorial_review
 * (status 'passed' or 'pending_review'); publishing requires 'passed'.
 * While it runs, editorial_review.status is 'running'.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { createJobs } from '@/lib/research/storage/jobs';
import { QA_MAX_ROUNDS } from '@/lib/research/jobs/handlers/quality-check';

export async function POST(req: NextRequest) {
  const { topic } = await req.json().catch(() => ({})) as { topic?: string };
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { data: d } = await supabase.from('topic_dossiers').select('editorial_review').eq('topic', topic).maybeSingle();
  if (!d) return NextResponse.json({ error: 'Dossier not found' }, { status: 404 });

  const { data: session } = await supabase
    .from('research_sessions')
    .select('id')
    .eq('topic', topic)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!session) return NextResponse.json({ error: 'No research session for this topic' }, { status: 400 });

  const { data: active } = await supabase
    .from('research_jobs')
    .select('id')
    .eq('topic', topic)
    .eq('job_type', 'quality_check')
    .in('status', ['pending', 'running'])
    .limit(1);
  if (active?.length) return NextResponse.json({ ok: true, status: 'running' });

  await createJobs([{
    session_id: session.id,
    topic,
    job_type: 'quality_check',
    params: { topic, round: 1, max_rounds: QA_MAX_ROUNDS },
    priority: 110,
  }]);
  const review = (d.editorial_review ?? {}) as Record<string, unknown>;
  await supabase.from('topic_dossiers')
    .update({ editorial_review: { ...review, status: 'running', started_at: new Date().toISOString() } })
    .eq('topic', topic);
  return NextResponse.json({ ok: true, status: 'running' });
}
