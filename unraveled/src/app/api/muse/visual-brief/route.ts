/**
 * POST /api/muse/visual-brief  { piece_id }
 *
 * On-demand house-style visual brief for one piece, so Muse renders FROM our art
 * direction instead of inventing imagery. Returns the exact Flux/ComfyUI
 * image_prompt, layout, palette, dimensions and a one-line visual_note the art
 * director produced under the UnraveledTruth style guide.
 *
 * This is the anti-fabrication leash for the static-image path: when a piece has
 * no pre-rendered source asset in /content, Muse calls this to get our exact
 * prompt, renders to it, and STILL must clear /visual-qa before posting. The
 * convergence score is never returned (machinery stays out of Muse's hands).
 * Read + trigger only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError, musePausedError } from '@/lib/muse/auth';
import { runArtDirector } from '@/lib/social/art-director-agent';
import { reportTitle } from '@/lib/report-title';

export const maxDuration = 120;
export const dynamic = 'force-dynamic';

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
    .select('id, topic, platform, content_type, text_content, supplementary')
    .eq('id', pieceId)
    .maybeSingle();
  if (error || !piece) return NextResponse.json({ error: 'Piece not found' }, { status: 404 });

  const { data: dossier } = await supabase
    .from('topic_dossiers')
    .select('title, best_convergence_score, synthesized_output')
    .eq('topic', piece.topic)
    .maybeSingle();

  const output = dossier?.synthesized_output as { traditions_analyzed?: string[]; title?: string } | null;
  const traditions = output?.traditions_analyzed ?? [];
  const title = reportTitle({ title: dossier?.title as string | null, synthesized_output: output, topic: piece.topic as string });

  let brief;
  try {
    brief = await runArtDirector({
      platform: piece.platform as string,
      content_type: piece.content_type as string,
      text_content: (piece.text_content as string) ?? '',
      supplementary: (piece.supplementary ?? null) as Record<string, unknown> | null,
      article_title: title,
      convergence_score: (dossier?.best_convergence_score as number) ?? 0, // internal only; used to pick template, never returned
      traditions,
    });
  } catch (err) {
    return NextResponse.json({ error: `Could not produce a visual brief: ${String(err)}` }, { status: 502 });
  }

  // Strip the score before it leaves our system — machinery never reaches Muse.
  const { score: _score, ...safeBrief } = brief;
  void _score;

  return NextResponse.json({
    piece_id: pieceId,
    visual_treatment: (piece.supplementary as Record<string, unknown> | null)?.visual_treatment ?? null,
    visual_brief: safeBrief,
  });
}
