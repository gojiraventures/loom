/**
 * POST /api/muse/motion-brief  { piece_id }
 *
 * On-demand shot-by-shot motion/video brief for a piece, so Muse can produce a
 * reel/motion graphic without inventing anything (on-screen text locked to our
 * copy, animating our real source image). The rendered result still must clear
 * POST /api/muse/visual-qa before posting. Read + trigger only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError, musePausedError } from '@/lib/muse/auth';
import { generateMotionBrief } from '@/lib/social/motion-brief';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

function onScreenFlat(text: string, supp: Record<string, unknown> | null): string {
  if (supp?.slides && Array.isArray(supp.slides)) {
    return (supp.slides as { header?: string; body?: string }[])
      .map((s) => [s.header, s.body].filter(Boolean).join(' — ')).join('\n');
  }
  if (supp?.posts && Array.isArray(supp.posts)) return (supp.posts as string[]).join('\n');
  return text;
}

export async function POST(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;
  const paused = await musePausedError();
  if (paused) return paused;

  let body: { piece_id?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const pieceId = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!pieceId) return NextResponse.json({ error: 'piece_id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();

  const { data: piece, error } = await supabase
    .from('social_content_pieces')
    .select('id, topic, content_type, text_content, supplementary')
    .eq('id', pieceId)
    .maybeSingle();
  if (error || !piece) return NextResponse.json({ error: 'Piece not found' }, { status: 404 });

  const [{ data: dossier }, { data: variants }] = await Promise.all([
    supabase.from('topic_dossiers').select('title, synthesized_output').eq('topic', piece.topic).maybeSingle(),
    supabase.from('social_design_variants').select('image_url, selected').eq('content_piece_id', pieceId).order('selected', { ascending: false }).limit(1),
  ]);
  const title = (dossier?.title as string)
    ?? ((dossier?.synthesized_output as { title?: string } | null)?.title)
    ?? (piece.topic as string);

  const supp = (piece.supplementary ?? null) as Record<string, unknown> | null;
  const brief = await generateMotionBrief({
    copy: (piece.text_content as string) ?? '',
    on_screen_text: onScreenFlat((piece.text_content as string) ?? '', supp),
    content_type: piece.content_type as string,
    article_title: title,
    source_asset_url: (variants?.[0]?.image_url as string) ?? null,
  });

  if (!brief) return NextResponse.json({ error: 'Could not produce a motion brief; try again.' }, { status: 502 });
  return NextResponse.json({ piece_id: pieceId, motion_brief: brief });
}
