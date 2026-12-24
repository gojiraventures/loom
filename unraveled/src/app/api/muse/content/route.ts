/**
 * GET /api/muse/content?topic=&platform=&status=&limit=
 *
 * Returns the generated pieces for a topic in a Muse-ready shape: the copy, the
 * exact on-screen text (so Muse never authors claims itself), the real source
 * design images to compose/animate FROM (the anti-fabrication lever — Muse works
 * from our rendered assets, not invented ones), the content type, and the live
 * article URL. Read-only. Defaults to draft pieces (freshly generated, not yet
 * posted). Muse never sees approved/published content it could re-post.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError, musePausedError } from '@/lib/muse/auth';

export const dynamic = 'force-dynamic';

/** The words that must appear on the visual, pulled from the piece so Muse can't
 *  invent on-screen copy. Shape depends on content type. */
function onScreenText(contentType: string, text: string, supp: Record<string, unknown> | null) {
  if (supp?.slides && Array.isArray(supp.slides)) {
    return { kind: 'slides', slides: supp.slides };
  }
  if (supp?.posts && Array.isArray(supp.posts)) {
    return { kind: 'thread', posts: supp.posts };
  }
  if (contentType === 'quote_card') {
    // text_content IS the pullquote rendered on the image.
    return { kind: 'pullquote', text };
  }
  return { kind: 'caption', text };
}

export async function GET(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;
  const paused = await musePausedError();
  if (paused) return paused;

  const { searchParams } = new URL(req.url);
  const topic = (searchParams.get('topic') ?? '').trim();
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });
  const platform = searchParams.get('platform');
  const status = searchParams.get('status') ?? 'draft';
  const limit = Math.min(Number(searchParams.get('limit') ?? 100) || 100, 200);

  const supabase = createServerSupabaseClient();

  const { data: dossier } = await supabase
    .from('topic_dossiers')
    .select('slug')
    .eq('topic', topic)
    .maybeSingle();
  const articleUrl = dossier?.slug ? `https://www.unraveledtruth.com/topics/${dossier.slug}` : null;

  let q = supabase
    .from('social_content_pieces')
    .select('id, platform, content_type, day_offset, sort_order, status, text_content, supplementary')
    .eq('topic', topic)
    .eq('status', status)
    .order('day_offset')
    .order('sort_order')
    .limit(limit);
  if (platform) q = q.eq('platform', platform);
  const { data: pieces, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const ids = (pieces ?? []).map((p) => p.id as string);
  const assetsByPiece = new Map<string, { image_url: string; width: number | null; height: number | null; selected: boolean }[]>();
  if (ids.length) {
    const { data: variants } = await supabase
      .from('social_design_variants')
      .select('content_piece_id, image_url, width, height, selected')
      .in('content_piece_id', ids);
    for (const v of variants ?? []) {
      if (!v.image_url) continue;
      const arr = assetsByPiece.get(v.content_piece_id as string) ?? [];
      arr.push({ image_url: v.image_url as string, width: v.width as number | null, height: v.height as number | null, selected: !!v.selected });
      assetsByPiece.set(v.content_piece_id as string, arr);
    }
  }

  const shaped = (pieces ?? []).map((p) => {
    const supp = (p.supplementary ?? {}) as Record<string, unknown>;
    const assets = (assetsByPiece.get(p.id as string) ?? []).sort((a, b) => Number(b.selected) - Number(a.selected));
    const visualTreatment = (supp.visual_treatment as string) ?? 'type_only';
    return {
      id: p.id,
      platform: p.platform,
      content_type: p.content_type,
      format: (supp.format as string) ?? null,
      day_offset: p.day_offset,
      status: p.status,
      copy: p.text_content,
      on_screen_text: onScreenText(p.content_type as string, (p.text_content as string) ?? '', supp),
      // Structured fields so Muse can render, dedupe and learn (Muse feedback).
      visual_treatment: visualTreatment,
      link_rule: (supp.link_rule as string) ?? 'none',
      hashtags: (supp.hashtags as string[]) ?? [],
      alt_text: (supp.alt_text as string) ?? '',
      // Scroll-stopper kit: headline, supporting_line, share_trigger, click_promise.
      headline_kit: (supp.headline_kit as Record<string, string>) ?? {
        headline: '', supporting_line: '', share_trigger: '', click_promise: '',
      },
      fact_ids: (supp.fact_ids as string[]) ?? [],
      hook_fact_id: (supp.hook_fact_id as string) ?? '',
      entities: (supp.entities as unknown[]) ?? [],
      data_points: (supp.data_points as unknown[]) ?? [],
      video_beats: (supp.video_beats as unknown[]) ?? [],
      // Real rendered images to compose/animate FROM. Empty is only legitimate
      // when visual_treatment is type_only (do NOT invent a photo in that case).
      source_assets: assets,
      // When a piece wants a photo/chart but we have no pre-rendered asset yet,
      // Muse should call POST /visual-brief for our house-style prompt and render
      // to it (then pass /visual-qa). type_only pieces never need this.
      needs_visual_brief: assets.length === 0 && (visualTreatment === 'photo' || visualTreatment === 'chart'),
      article_url: articleUrl,
    };
  });

  return NextResponse.json({ topic, article_url: articleUrl, count: shaped.length, pieces: shaped });
}
