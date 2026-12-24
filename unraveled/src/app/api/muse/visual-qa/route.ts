/**
 * POST /api/muse/visual-qa  { piece_id, asset_url | asset_base64, asset_mime? }
 *
 * Muse calls this AFTER rendering a visual and BEFORE posting. We check the
 * rendered asset against the piece's vetted copy, exact on-screen text, and our
 * approved source image, and return { pass, reasons }. Muse may only post on a
 * pass. Fail-closed throughout. Read + judge only.
 */
import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { museAuthError, musePausedError } from '@/lib/muse/auth';
import { visualQa, type RenderedAsset } from '@/lib/social/visual-qa';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

const MAX_ASSETS = 10;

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
  const paused = await musePausedError();
  if (paused) return paused;

  interface AssetRef { url?: string; base64?: string; mime?: string }
  let body: {
    piece_id?: string;
    asset_url?: string; asset_base64?: string; asset_mime?: string;
    assets?: AssetRef[]; // extra slides/frames of the same set
    revision?: string | number;
  };
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }
  const pieceId = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!pieceId) return NextResponse.json({ error: 'piece_id required' }, { status: 400 });

  // Resolve the primary rendered asset.
  const resolve = async (ref: AssetRef): Promise<RenderedAsset | null> =>
    ref.base64 ? { base64: ref.base64, mime: ref.mime ?? 'image/png' } : ref.url ? await fetchImage(ref.url) : null;

  const rendered = await resolve({ url: body.asset_url, base64: body.asset_base64, mime: body.asset_mime });
  if (!rendered) return NextResponse.json({ error: 'Provide a readable asset_url or asset_base64 (+asset_mime)' }, { status: 400 });

  // Resolve any additional slides/frames (carousel sets, video keyframes).
  const extra = (body.assets ?? []).slice(0, MAX_ASSETS - 1);
  const frames: RenderedAsset[] = [];
  for (const ref of extra) {
    const a = await resolve(ref);
    if (!a) return NextResponse.json({ error: 'One of assets[] was not a readable image (url or base64 + mime)' }, { status: 400 });
    frames.push(a);
  }

  // Bind a verdict to the exact asset set + revision, so a stale asset can't
  // reuse an old pass (Muse feedback: pass tied to piece, revision, asset hash).
  const hash = createHash('sha256');
  for (const a of [rendered, ...frames]) hash.update(a.base64);
  const assetHash = hash.digest('hex').slice(0, 32);
  const revision = body.revision != null ? String(body.revision) : null;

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
    frames: frames.length ? frames : undefined,
    source: source ?? undefined,
  });

  return NextResponse.json({
    ...result,
    piece_id: pieceId,
    revision,
    asset_hash: assetHash,
    assets_reviewed: 1 + frames.length,
  });
}
