/**
 * GET  /api/admin/social/pieces?topic=...&platform=...&status=...
 * PATCH /api/admin/social/pieces
 *   Body: { id, status?, text_content?, supplementary?, scheduled_at? }
 *
 * Instagram and Facebook pieces are queued in Buffer when scheduled. Before a
 * queued piece is unscheduled or rescheduled its Buffer post is deleted, so it
 * never goes out twice or after being pulled. X is posted by the social-post
 * cron, not Buffer.
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { BUFFER_PLATFORMS, articleUrlFor, cancelBufferPost, queuePieceInBuffer, type QueueablePiece } from '@/lib/social/buffer-queue';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const topic    = searchParams.get('topic');
  const platform = searchParams.get('platform');
  const status   = searchParams.get('status');

  const calendar = searchParams.get('calendar') === '1';
  const offset = Number(searchParams.get('offset') ?? 0);
  if (calendar && (!Number.isSafeInteger(offset) || offset < 0 || topic)) {
    return NextResponse.json({ error: 'Invalid calendar request' }, { status: 400 });
  }
  const supabase = createServerSupabaseClient();
  let query = supabase
    .from('social_content_pieces')
    .select('*', calendar ? { count: 'exact' } : {})
    .order('day_offset', { ascending: true })
    .order('sort_order', { ascending: true });

  if (calendar) query = query.not('scheduled_at', 'is', null).order('id').range(offset, offset + 199);
  if (topic)    query = query.eq('topic', topic);
  if (platform) query = query.eq('platform', platform);
  if (status)   query = query.eq('status', status);

  const { data, count, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (calendar) return NextResponse.json({ pieces: data ?? [], total: count });
  if(topic&&data?.length){
    const {data:checks,error:checkError}=await supabase.from('social_qa_results')
      .select('content_piece_id,result,summary,checked_at,issues').in('content_piece_id',data.map(p=>p.id));
    const byId=new Map(checks?.map(q=>[q.content_piece_id,q]));
    return NextResponse.json({pieces:data.map(p=>{
      const qa=byId.get(p.id);
      return {...p,_qaError:!!checkError,_qa:qa&&Date.parse(qa.checked_at)>=Date.parse(p.updated_at)?qa:null};
    })});
  }
  return NextResponse.json({ pieces: data ?? [] });
}

export async function PATCH(req: NextRequest) {
  const body = await req.json() as {
    id: string;
    revision?: string;
    status?: string;
    text_content?: string;
    supplementary?: Record<string, unknown>;
    scheduled_at?: string | null;
  };

  if (!body.id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();

  const { data: current, error: loadErr } = await supabase
    .from('social_content_pieces')
    .select('id, topic, platform, content_type, text_content, supplementary, status, scheduled_at, updated_at')
    .eq('id', body.id)
    .single();
  if (loadErr || !current) return NextResponse.json({ error: 'Piece not found' }, { status: 404 });
  const piece = current as QueueablePiece & { status: string; scheduled_at: string | null };

  if(body.revision!==undefined&&body.revision!==current.updated_at)return NextResponse.json({error:'Post changed. Reload and review it again.'},{status:409});
  if(body.status==='scheduled'&&(!['approved','scheduled'].includes(piece.status)||!body.scheduled_at||!(Date.parse(body.scheduled_at)>Date.now()))){
    return NextResponse.json({error:'Choose a future time for an approved post.'},{status:409});
  }
  if(body.status==='approved'&&piece.status!=='scheduled'){
    if(piece.status!=='draft'||body.revision!==current.updated_at)
      return NextResponse.json({error:'Post changed. Reload and review before approving.'},{status:409});
    const {data:qa,error:qaError}=await supabase.from('social_qa_results').select('result,checked_at')
      .eq('content_piece_id',body.id).maybeSingle();
    if(qaError||!qa||!['pass','flag'].includes(qa.result)||!(Date.parse(qa.checked_at)>=Date.parse(current.updated_at)))
      return NextResponse.json({error:'Run QA on this revision and clear blocking issues before approval.'},{status:409});
  }
  if (piece.platform === 'x') {
    if (piece.supplementary?.x_sending) {
      return NextResponse.json({ error: 'X delivery pending. Refresh and verify before editing.' }, { status: 409 });
    }
    if (body.status === 'scheduled' && !['approved', 'scheduled'].includes(piece.status)) {
      return NextResponse.json({ error: 'Approve the post before scheduling it.' }, { status: 409 });
    }
    if (Array.isArray(piece.supplementary?.posted_tweet_ids) && piece.supplementary.posted_tweet_ids.length && (body.text_content !== undefined || body.supplementary !== undefined)) {
      return NextResponse.json({ error: 'Cannot edit a partially published thread.' }, { status: 409 });
    }
  }

  const leavingSchedule = body.status !== undefined && body.status !== 'scheduled' && piece.status === 'scheduled';
  const rescheduling = body.status === 'scheduled' && !!body.scheduled_at && body.scheduled_at !== piece.scheduled_at;
  // Editing the text of a post already queued in Buffer: Buffer still holds the
  // old copy, so replace it at the same time slot.
  const editingQueued = !leavingSchedule && !rescheduling && piece.status === 'scheduled'
    && !!piece.supplementary?.buffer_post_id && !!piece.scheduled_at
    && (body.text_content !== undefined || body.supplementary !== undefined);
  const requeueAt = rescheduling ? body.scheduled_at! : editingQueued ? piece.scheduled_at! : null;

  // Pull the queued Buffer copy before unscheduling, moving or re-texting it
  if ((leavingSchedule || requeueAt) && piece.supplementary?.buffer_post_id) {
    try {
      await cancelBufferPost(supabase, piece);
    } catch (err) {
      return NextResponse.json(
        { error: `Couldn't remove the queued post from Buffer, so it was left scheduled: ${String(err)}` },
        { status: 502 },
      );
    }
  }

  let bufferPostId: string | undefined;
  if (requeueAt && BUFFER_PLATFORMS.has(piece.platform)) {
    const { data: dossier } = await supabase
      .from('topic_dossiers')
      .select('slug')
      .eq('topic', piece.topic)
      .single();
    try {
      const edited: QueueablePiece = {
        ...piece,
        text_content: body.text_content ?? piece.text_content,
        supplementary: body.supplementary ?? piece.supplementary,
      };
      bufferPostId = await queuePieceInBuffer(supabase, edited, requeueAt, articleUrlFor(dossier?.slug, piece.topic));
      console.log(`[pieces] Queued ${piece.platform} piece ${body.id} in Buffer → ${bufferPostId}`);
    } catch (err) {
      // Nothing else posts Instagram/Facebook — don't mark it scheduled
      console.error(`[pieces] Buffer queue failed for ${body.id}:`, err);
      if (editingQueued) {
        // The old copy is already gone from Buffer; take it off the schedule so the board is honest
        await supabase.from('social_content_pieces').update({ status: 'approved', scheduled_at: null }).eq('id', body.id);
        return NextResponse.json({ error: `Removed the old version from Buffer, but Buffer didn't accept the edited one, so the post is back in Approved: ${String(err)}` }, { status: 502 });
      }
      return NextResponse.json({ error: `Buffer didn't accept the post: ${String(err)}` }, { status: 502 });
    }
  }

  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.status       !== undefined) update.status       = body.status;
  if (body.text_content !== undefined) update.text_content = body.text_content;
  if (body.scheduled_at !== undefined) update.scheduled_at = body.scheduled_at;

  // buffer_post_id is owned by the server: a client edit to supplementary must
  // not drop it (we'd lose the ability to cancel) or resurrect a cancelled one.
  if (body.supplementary !== undefined || bufferPostId) {
    const { buffer_post_id: _clientCopy, ...edited } = body.supplementary ?? {};
    const base = body.supplementary !== undefined ? edited : (piece.supplementary ?? {});
    const liveId = bufferPostId ?? (piece.supplementary?.buffer_post_id as string | undefined);
    update.supplementary = liveId ? { ...base, buffer_post_id: liveId } : base;
  }

  const { data, error } = await supabase
    .from('social_content_pieces')
    .update(update)
    .eq('id', body.id)
    .eq('status', piece.status)
    .eq('updated_at',current.updated_at)
    .is('supplementary->>x_sending', null)
    .select()
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ piece: data, buffer_post_id: bufferPostId ?? null });
}
