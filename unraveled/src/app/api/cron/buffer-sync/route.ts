/**
 * GET /api/cron/buffer-sync
 *
 * Runs every 30 minutes via Vercel Cron.
 * Finds scheduled pieces that have a Buffer post ID and checks whether
 * Buffer has published them. If sent, marks the piece as 'published'.
 *
 * Auth: Bearer ${CRON_SECRET}
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { receipt } from '@/lib/social/buffer-receipt';
import { recordPublishedPost } from '@/lib/social/published-posts';

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || req.headers.get('authorization') !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const supabase = createServerSupabaseClient();

  // Find all scheduled pieces that have been handed off to Buffer
  const { data: pieces, error } = await supabase
    .from('social_content_pieces')
    .select('id, topic, platform, supplementary, updated_at')
    .eq('status', 'scheduled')
    .in('platform', ['facebook', 'instagram'])
    .not('supplementary->>buffer_post_id', 'is', null)
    .lte('scheduled_at', new Date().toISOString())
    .order('scheduled_at');

  if (error) {
    console.error('[buffer-sync] DB error:', error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!pieces || pieces.length === 0) {
    return NextResponse.json({ ok: true, checked: 0, published: 0 });
  }

  let checked = 0;
  let published = 0;
  let errors = 0;

  for (const piece of pieces) {
    const supplementary = piece.supplementary as Record<string, unknown> | null;
    const bufferPostId = supplementary?.buffer_post_id as string | undefined;
    if (!bufferPostId) continue;

    const result = await receipt(bufferPostId);
    checked++;
    if (result.status === 'credentials' || result.status === 'unavailable') {
      console.error('[buffer-sync] Receipt check stopped', result.status);
      return NextResponse.json(
        { ok: false, checked, published, errors, reason: result.status },
        { status: 503 },
      );
    }
    if (result.status === 'sent') {
      const { data: changed, error: writeError } = await supabase
        .from('social_content_pieces')
        .update({
          status: 'published',
          supplementary: { ...supplementary, buffer_published_at: result.sentAt },
        })
        .eq('id', piece.id)
        .eq('status', 'scheduled')
        .eq('updated_at', piece.updated_at)
        .eq('supplementary->>buffer_post_id', bufferPostId)
        .select('id')
        .maybeSingle();
      if (writeError || !changed) {
        errors++;
        continue;
      }
      await recordPublishedPost(supabase, {
        topic: piece.topic,
        platform: piece.platform,
        contentPieceId: piece.id,
        platformPostId: bufferPostId,
        publishedAt: result.sentAt,
      });
      published++;
    } else if (['unknown', 'error', 'draft'].includes(result.status)) errors++;
  }
  return NextResponse.json({ ok: errors === 0, checked, published, errors });
}
