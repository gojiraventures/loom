/**
 * Shared Buffer queue handling for social pieces.
 *
 * Instagram and Facebook go out through Buffer. A piece that has been queued
 * carries supplementary.buffer_post_id; that post must be deleted from Buffer
 * before the piece is unscheduled or rescheduled, otherwise it still goes out
 * (and rescheduling would queue a second copy).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { bufferAvailable, deleteBufferPost, postViaBuffer, type BufferPlatform } from '@/lib/external/buffer-api';

export const BUFFER_PLATFORMS = new Set(['instagram', 'facebook']);

export type QueueablePiece = {
  id: string;
  topic: string;
  platform: string;
  text_content: string | null;
  supplementary: Record<string, unknown> | null;
};

export function articleUrlFor(slug: string | null | undefined, topic: string): string {
  return `https://www.unraveledtruth.com/topics/${slug ?? topic.toLowerCase().replace(/\s+/g, '-')}`;
}

/**
 * Image URLs to publish for a piece, in order. For a carousel this is every
 * slide of the selected set (slide_1..n or grok_k_slide_1..n), not just the
 * one row flagged selected.
 */
export async function selectedImageUrls(supabase: SupabaseClient, pieceId: string): Promise<string[]> {
  const { data } = await supabase
    .from('social_design_variants')
    .select('variant_label, image_url, selected')
    .eq('content_piece_id', pieceId);
  const rows = (data ?? []) as { variant_label: string; image_url: string; selected: boolean }[];
  if (rows.length === 0) return [];

  const chosen = rows.find((r) => r.selected)
    ?? rows.find((r) => /^(grok_1_)?slide_1$/.test(r.variant_label));
  if (!chosen) return [];

  const m = chosen.variant_label.match(/^(.*?)slide_\d+$/);
  if (!m) return [chosen.image_url];

  const prefix = m[1];
  return rows
    .map((r) => ({ r, n: r.variant_label.startsWith(prefix) ? r.variant_label.slice(prefix.length).match(/^slide_(\d+)$/) : null }))
    .filter((x): x is { r: typeof rows[number]; n: RegExpMatchArray } => !!x.n)
    .sort((a, b) => Number(a.n[1]) - Number(b.n[1]))
    .map((x) => x.r.image_url);
}

/** Queue a piece in Buffer for scheduledAt. Returns the Buffer post id. */
export async function queuePieceInBuffer(
  supabase: SupabaseClient,
  piece: QueueablePiece,
  scheduledAt: string,
  articleUrl: string,
): Promise<string> {
  if (!bufferAvailable(piece.platform as BufferPlatform)) {
    throw new Error(`Buffer not configured for ${piece.platform} (token or channel ID missing)`);
  }
  const sup = piece.supplementary as { posts?: string[]; caption?: string } | null;
  let text = sup?.caption ?? sup?.posts?.[0] ?? piece.text_content ?? '';
  if (!text.includes('unraveledtruth.com')) text = `${text}\n\n${articleUrl}`;

  const images = await selectedImageUrls(supabase, piece.id);
  return postViaBuffer(piece.platform as BufferPlatform, text, images, scheduledAt);
}

/**
 * Delete the piece's queued Buffer post, if any, and drop buffer_post_id from
 * the row. Throws if Buffer refuses, leaving the row untouched so the id is
 * not lost.
 */
export async function cancelBufferPost(supabase: SupabaseClient, piece: QueueablePiece): Promise<void> {
  const bufferPostId = piece.supplementary?.buffer_post_id as string | undefined;
  if (!bufferPostId) return;

  await deleteBufferPost(bufferPostId);

  const { buffer_post_id: _removed, ...rest } = piece.supplementary ?? {};
  const { error } = await supabase
    .from('social_content_pieces')
    .update({ supplementary: rest })
    .eq('id', piece.id);
  if (error) throw new Error(`Buffer post deleted but DB update failed: ${error.message}`);
  piece.supplementary = rest;
}
