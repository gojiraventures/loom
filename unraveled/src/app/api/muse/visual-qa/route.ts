/**
 * POST /api/muse/visual-qa  { piece_id, asset_url | asset_base64, asset_mime? }
 *
 * Muse calls this AFTER rendering a visual and BEFORE posting. We check the
 * rendered asset against the piece's vetted copy, exact on-screen text, and our
 * approved source image, and return { pass, reasons }. Muse may only post on a
 * pass. Fail-closed throughout. Read + judge only.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError } from '@/lib/muse/auth';
import { visualQa } from '@/lib/social/visual-qa';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

/** Flat on-screen-text string from a piece, mirroring /content's structured version. */
function onScreenString(contentType: string, text: string, supp: Record<string, unknown> | null): string {
  if (supp?.slides && Array.isArray(supp.slides)) {
    return (supp.slides as { header?: string; body?: string }[])
      .map((s) => [s.header, s.body].filter(Boolean).join(' — ')).join('\n');
  }
  if (supp?.posts && Array.isArray(supp.posts)) return (supp.posts as string[]).join('\n');
  return text;
}

async function fetchImage(url: string): Promise<{ base64: string; mime: string } | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const mime = res.headers.get('content-type') ?? 'image/jpeg';
    if (!mime.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 12 * 1024 * 1024) return null; // sanity cap
    return { base64: buf.toString('base64'), mime };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const denied = museAuthError(req);
  if (denied) return denied;

  let body: { piece_id?: string; asset_url?: string; asset_base64?: string; asset_mime?: string };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const pieceId = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!pieceId) return NextResponse.json({ error: 'piece_id required' }, { status: 400 });

  // Resolve the rendered asset.
  let rendered: { base64: string; mime: string } | null = null;
  if (body.asset_base64) rendered = { base64: body.asset_base64, mime: body.asset_mime ?? 'image/png' };
  else if (body.asset_url) rendered = await fetchImage(body.asset_url);
  if (!rendered) return NextResponse.json({ error: 'Provide a readable asset_url or asset_base64 (+asset_mime)' }, { status: 400 });

  const supabase = createServerSupabaseClient();

  const { data: piece, error } = await supabase
    .from('social_content_pieces')
    .select('id, topic, content_type, text_content, supplementary')
    .eq('id', pieceId)
    .maybeSingle();
  if (error || !piece) return NextResponse.json({ error: 'Piece not found' }, { status: 404 });

  const supp = (piece.supplementary ?? null) as Record<string, unknown> | null;
  const copy = (piece.text_content as string) ?? '';
  const onScreen = onScreenString(piece.content_type as string, copy, supp);

  // Article title + our approved source image (first selected design variant).
  const [{ data: dossier }, { data: variants }] = await Promise.all([
    supabase.from('topic_dossiers').select('title, synthesized_output').eq('topic', piece.topic).maybeSingle(),
    supabase.from('social_design_variants').select('image_url, selected').eq('content_piece_id', pieceId).order('selected', { ascending: false }).limit(1),
  ]);
  const title = (dossier?.title as string)
    ?? ((dossier?.synthesized_output as { title?: string } | null)?.title)
    ?? (piece.topic as string);
  const sourceUrl = variants?.[0]?.image_url as string | undefined;
  const source = sourceUrl ? await fetchImage(sourceUrl) : null;

  const result = await visualQa({
    copy,
    on_screen_text: onScreen,
    content_type: piece.content_type as string,
    article_title: title,
    rendered,
    source: source ?? undefined,
  });

  return NextResponse.json(result);
}
