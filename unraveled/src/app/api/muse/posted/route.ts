/**
 * POST /api/muse/posted  { piece_id, platform, platform_post_id, url?, posted_at? }
 *
 * Record-only callback. After Muse posts a piece on its own side, it tells us
 * what went out. We append one row to social_published_posts (deduped on
 * platform + platform_post_id) so:
 *   - double-posting is caught (idempotent),
 *   - engagement snapshots and the generator's past-performance loop have a row
 *     to hang off, feeding format performance back into idea ranking.
 *
 * This is the ONLY place Muse writes, and it writes only an analytics record —
 * never content, approval, schedule, or publish state. Read + trigger + check +
 * this one append.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError } from '@/lib/muse/auth';
import { recordPublishedPost } from '@/lib/social/published-posts';

export const dynamic = 'force-dynamic';

const PLATFORMS = new Set(['x', 'instagram', 'facebook', 'youtube', 'tiktok']);

export async function POST(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;

  let body: { piece_id?: string; platform?: string; platform_post_id?: string; url?: string; posted_at?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }

  const pieceId = typeof body.piece_id === 'string' ? body.piece_id : '';
  const platform = typeof body.platform === 'string' ? body.platform.toLowerCase().trim() : '';
  const platformPostId = typeof body.platform_post_id === 'string' ? body.platform_post_id.trim() : '';
  if (!pieceId) return NextResponse.json({ error: 'piece_id required' }, { status: 400 });
  if (!PLATFORMS.has(platform)) return NextResponse.json({ error: `platform must be one of ${[...PLATFORMS].join(', ')}` }, { status: 400 });
  if (!platformPostId) return NextResponse.json({ error: 'platform_post_id required' }, { status: 400 });

  const publishedAt = typeof body.posted_at === 'string' && !Number.isNaN(Date.parse(body.posted_at))
    ? new Date(body.posted_at).toISOString()
    : new Date().toISOString();

  const supabase = createServerSupabaseClient();

  // Resolve the piece's topic and confirm it exists (no caller-supplied topic trusted).
  const { data: piece } = await supabase
    .from('social_content_pieces')
    .select('id, topic')
    .eq('id', pieceId)
    .maybeSingle();
  if (!piece) return NextResponse.json({ error: 'Piece not found' }, { status: 404 });

  const result = await recordPublishedPost(supabase, {
    topic: piece.topic as string,
    platform,
    contentPieceId: pieceId,
    platformPostId,
    publishedAt,
    postUrl: typeof body.url === 'string' ? body.url : undefined,
  });

  if (result.error) return NextResponse.json({ error: result.error }, { status: 500 });
  return NextResponse.json({
    ok: true,
    recorded: result.inserted,
    duplicate: !result.inserted, // already recorded = idempotent no-op
    piece_id: pieceId,
    platform,
    platform_post_id: platformPostId,
  });
}
