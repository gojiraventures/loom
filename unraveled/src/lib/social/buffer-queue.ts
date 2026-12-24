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
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';

export const BUFFER_PLATFORMS = new Set(['instagram', 'facebook']);

export type QueueablePiece = {
  id: string;
  topic: string;
  platform: string;
  content_type?: string;
  text_content: string | null;
  supplementary: Record<string, unknown> | null;
};

export function articleUrlFor(slug: string | null | undefined, topic: string): string {
  return `https://www.unraveledtruth.com/topics/${slug ?? topic.toLowerCase().replace(/\s+/g, '-')}`;
}

const ARTICLE_LINK_RE = /https?:\/\/(?:www\.)?unraveledtruth\.com\/topics\/[^\s?#)]+/g;

/** Tag an article link so analytics can tell which platform and post sent the reader. */
export function withUtm(url: string, platform: string, contentType?: string): string {
  const u = new URL(url);
  u.searchParams.set('utm_source', platform === 'x' ? 'twitter' : platform);
  u.searchParams.set('utm_medium', 'social');
  u.searchParams.set('utm_campaign', u.pathname.split('/').filter(Boolean).pop() ?? 'article');
  if (contentType) u.searchParams.set('utm_content', contentType);
  return u.toString();
}

/** Add UTM tags to every untagged article link in a post's text. */
export function tagArticleLinks(text: string, platform: string, contentType?: string): string {
  return text.replace(ARTICLE_LINK_RE, (m, offset: number, whole: string) =>
    whole[offset + m.length] === '?' ? m : withUtm(m, platform, contentType));
}

/**
 * Final caption for a Buffer platform. Instagram captions can't hold a
 * clickable link, so links are replaced with a "link in bio" line; Facebook
 * gets the tagged article link.
 */
export function bufferCaption(piece: QueueablePiece, articleUrl: string): string {
  const sup = piece.supplementary as { posts?: string[]; caption?: string } | null;
  let text = sup?.caption ?? sup?.posts?.[0] ?? piece.text_content ?? '';
  if (piece.platform === 'instagram') {
    text = text
      .replace(ARTICLE_LINK_RE, '')
      .split('\n')
      // drop lead-ins the link leaves behind ("Read more:", "Full article →")
      .filter((line) => !/^\s*[\w\s'’-]{0,40}[:→]\s*$/.test(line))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!/link in (our )?bio/i.test(text)) text = `${text}\n\nFull research: link in bio.`;
    return text;
  }
  if (!text.includes('unraveledtruth.com')) text = `${text}\n\n${articleUrl}`;
  return tagArticleLinks(text, piece.platform, piece.content_type);
}

/**
 * Alt text for each image, built from the piece's own slide or post text —
 * no extra model call. Screen readers get what the card says.
 */
export function altTexts(piece: QueueablePiece, count: number): string[] {
  const sup = piece.supplementary as { slides?: { header?: string; body?: string }[]; caption?: string } | null;
  const clip = (t: string) => (t.length > 400 ? `${t.slice(0, 397)}…` : t);
  const fallback = clip(`UnraveledTruth card: ${(piece.text_content ?? sup?.caption ?? '').replace(ARTICLE_LINK_RE, '').trim()}`);
  return Array.from({ length: count }, (_, i) => {
    const slide = sup?.slides?.[i];
    if (slide && (slide.header || slide.body)) {
      return clip(`Slide ${i + 1} of ${count}. ${slide.header ? `${slide.header}. ` : ''}${slide.body ?? ''}`.trim());
    }
    return fallback;
  });
}

/**
 * Image URLs to publish for a piece, in order. For a carousel this is every
 * slide of the selected set (slide_1..n or grok_k_slide_1..n), not just the
 * one row flagged selected.
 */
export async function selectedImageUrls(supabase: SupabaseClient, pieceId: string, requireSelection = false): Promise<string[]> {
  const { data, error } = await supabase
    .from('social_design_variants')
    .select('variant_label, image_url, selected')
    .eq('content_piece_id', pieceId);
  if (error || !Array.isArray(data)) throw new Error('Could not verify the attached design. Retry before publishing.');
  const rows = data as { variant_label: string; image_url: string; selected: boolean }[];
  if (rows.length === 0) return [];

  if (requireSelection && rows.filter(r => r.selected).length !== 1) {
    throw new Error('Select one design before publishing to X.');
  }
  const chosen = rows.find((r) => r.selected)
    ?? rows.find((r) => /^(grok_1_)?slide_1$/.test(r.variant_label));
  if (!chosen) return [];

  if (!chosen.image_url?.trim()) throw new Error('Selected design has no image URL.');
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
  if (await switchOn('social_posting_paused')) throw new Error(PAUSED_MESSAGES.social_posting_paused);
  if (!bufferAvailable(piece.platform as BufferPlatform)) {
    throw new Error(`Buffer not configured for ${piece.platform} (token or channel ID missing)`);
  }
  const images = await selectedImageUrls(supabase, piece.id);
  const alts = altTexts(piece, images.length);
  return postViaBuffer(
    piece.platform as BufferPlatform,
    bufferCaption(piece, articleUrl),
    images.map((url, i) => ({ url, altText: alts[i] })),
    scheduledAt,
  );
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
