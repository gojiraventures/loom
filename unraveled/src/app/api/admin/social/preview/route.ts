import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { planXPosts } from '@/lib/social/x-delivery';
import { articleUrlFor, altTexts, bufferCaption, selectedImageUrls } from '@/lib/social/buffer-queue';
export async function GET(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const id = new URL(req.url).searchParams.get('id');
  if (!id) return Response.json({ error: 'Missing post' }, { status: 400 });
  const db = createServerSupabaseClient();
  const { data: piece } = await db
    .from('social_content_pieces')
    .select('id,topic,content_type,platform,supplementary,text_content,updated_at')
    .eq('id', id)
    .single();
  if (!piece) return Response.json({ error: 'Post unavailable' }, { status: 404 });
  try {
    const { data: article } = await db
      .from('topic_dossiers')
      .select('slug,published')
      .eq('topic', piece.topic)
      .single();
    if (!article) throw Error();
    const x = piece.platform === 'x';
    const images = (await selectedImageUrls(db, id, true)).slice(0, x ? 1 : undefined);
    if (piece.platform === 'instagram' && !images.length)
      return Response.json({ error: 'Select an Instagram image before approval.' }, { status: 422 });
    const scheduled = x
      ? planXPosts(piece, 'scheduled', article.slug)
      : [bufferCaption(piece, articleUrlFor(article.slug, piece.topic))];
    const manual = x ? planXPosts(piece, 'manual', article.slug) : scheduled;
    return Response.json(
      {
        scheduled,
        manual,
        images,
        alts: x ? [] : altTexts(piece, images.length),
        revision: piece.updated_at,
        live: article.published,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch {
    return Response.json({ error: 'Check the article, post text and selected design.' }, { status: 422 });
  }
}
