import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { syncAnchorsForTopic, syncAllAnchors } from '@/lib/media/anchor-sync';
import { ANCHOR_MEDIA } from '@/lib/media/anchor-seed';

// GET /api/admin/anchor-media?topic=xxx  — list media for a topic (or all seeds)
export async function GET(req: NextRequest) {
  const topic = req.nextUrl.searchParams.get('topic');
  const mode = req.nextUrl.searchParams.get('mode'); // 'seeds' | 'db'

  if (mode === 'seeds') {
    // Return raw seed registry
    const filtered = topic
      ? ANCHOR_MEDIA.filter(
          (a) => a.topics.includes(topic) || a.tags.some((t) => topic.toLowerCase().includes(t)),
        )
      : ANCHOR_MEDIA;
    return NextResponse.json({ seeds: filtered });
  }

  // Default: return from DB
  const supabase = createServerSupabaseClient();
  const params = req.nextUrl.searchParams;
  const image = mode === 'images',
    library = image || mode === 'media';
  const page = Number(params.get('page') || 1);
  if (!Number.isSafeInteger(page) || page < 1 || page > 100000)
    return NextResponse.json({ error: 'Invalid page' }, { status: 400 });
  let query = supabase
    .from(image ? 'topic_images' : 'topic_media')
    .select(
      image
        ? 'id,topic,title,source,license,attribution,author,source_page_url,thumbnail_url,image_url,cropped_url,status,featured'
        : '*',
      { count: 'exact' },
    )
    .order('featured', { ascending: false })
    .order('id');
  if (!library) query = query.eq('is_anchor', true);
  if (topic) query = query.eq('topic', topic);
  const q = (params.get('q') || '')
    .replace(/[^\p{L}\p{N} .'-]/gu, ' ')
    .trim()
    .slice(0, 120);
  if (q)
    query = query.or(
      ['title', 'topic', image ? 'author' : 'channel_name'].map((f) => f + '.ilike."%' + q + '%"').join(','),
    );
  switch (params.get('filter')) {
    case 'pending':
      query = image ? query.in('status', ['suggested', 'pending_review']) : query.eq('approved', false);
      break;
    case 'featured':
      query = query.eq('featured', true);
      break;
    case 'license':
      if (image) query = query.is('license', null);
      break;
    case 'crop':
      if (image) query = query.not('cropped_url', 'is', null);
      break;
    case 'anchor':
      if (!image) query = query.eq('is_anchor', true);
      break;
  }
  if (library) query = query.range((page - 1) * 24, page * 24 - 1);
  const { data, error, count } = await query;
  if (error || !data || count === null)
    return NextResponse.json({ error: 'Media unavailable' }, { status: 503 });
  return NextResponse.json({ media: data, total: count });
}

// POST /api/admin/anchor-media  — sync anchors for a topic, or sync all
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { topic, sync_all } = body as Record<string, unknown>;

  if (sync_all) {
    const result = await syncAllAnchors();
    return NextResponse.json(result);
  }

  if (typeof topic !== 'string' || !topic.trim()) {
    return NextResponse.json({ error: 'topic required' }, { status: 400 });
  }

  const count = await syncAnchorsForTopic(topic.trim());
  return NextResponse.json({ synced: count, topic });
}

// PATCH /api/admin/anchor-media  — approve/feature/sort a media item
export async function PATCH(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { id, approved, featured, sort_order } = body as Record<string, unknown>;
  if (typeof id !== 'string') return NextResponse.json({ error: 'id required' }, { status: 400 });

  const update: Record<string, unknown> = {};
  if (typeof approved === 'boolean') update.approved = approved;
  if (typeof featured === 'boolean') update.featured = featured;
  if (typeof sort_order === 'number') update.sort_order = sort_order;

  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from('topic_media').update(update).eq('id', id).select('id').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

// DELETE /api/admin/anchor-media  — remove a media item from a topic
export async function DELETE(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { id } = body as Record<string, unknown>;
  if (typeof id !== 'string') return NextResponse.json({ error: 'id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from('topic_media').delete().eq('id', id).select('id').single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
