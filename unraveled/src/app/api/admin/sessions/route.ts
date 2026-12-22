import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

/**
 * DELETE /api/admin/sessions?id=...
 *
 * Cancels every unfinished job, then deletes the session. If a job is mid-run
 * it can't be interrupted, so the session is marked failed and kept; its
 * running job can no longer complete (completeJob only acts on running jobs).
 * Deleting again once it has stopped removes it.
 */
export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });
  const supabase = createServerSupabaseClient();

  const { data: cancelled, error: cancelErr } = await supabase
    .from('research_jobs')
    .update({ status: 'failed', last_error: 'Session cancelled by admin', updated_at: new Date().toISOString() })
    .eq('session_id', id)
    .in('status', ['pending', 'running', 'awaiting_approval'])
    .select('id, status, locked_by');
  if (cancelErr) return NextResponse.json({ error: cancelErr.message }, { status: 500 });

  // Rows returned carry the new status; a lock means a worker was mid-run
  const wasRunning = (cancelled ?? []).filter((j) => j.locked_by);
  if (wasRunning.length > 0) {
    await supabase.from('research_sessions').update({ status: 'failed' }).eq('id', id);
    return NextResponse.json({
      ok: true,
      stopping: true,
      message: `${wasRunning.length} step(s) were mid-run and will finish their current call. The session is stopped; delete it again in a few minutes to remove it.`,
    });
  }

  await supabase.from('research_jobs').delete().eq('session_id', id);

  const { error } = await supabase.from('research_sessions').delete().eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function GET(req:Request) {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('research_sessions')
    .select('id, topic, title, status, pipeline_locked, session_type, research_questions, synthesized_output, created_at, started_at, completed_at, error_log')
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const params=new URL(req.url).searchParams;
  const topic=params.get('topic');
  if(topic){
    const {data:matches,error:lookupError}=await supabase.from('research_sessions')
      .select('id,topic,status,created_at').eq('topic',topic).eq('status','complete').order('created_at',{ascending:false}).limit(1);
    if(lookupError)return NextResponse.json({error:'Session unavailable'},{status:503});
    return NextResponse.json({sessions:matches});
  }
  const focus=params.get('focus');
  if(focus && !data?.some(row=>row.id===focus)){
    const {data: extra}=await supabase.from('research_sessions')
      .select('id, topic, title, status, pipeline_locked, session_type, research_questions, synthesized_output, created_at, started_at, completed_at, error_log')
      .eq('id',focus).maybeSingle();
    if(extra)data?.push(extra);
  }
  return NextResponse.json({ sessions: data ?? [] });
}
