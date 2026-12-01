/**
 * PUT /api/admin/images/placement
 *   Body: { topic, slots: { hero, inline1, inline2, inline3 }: id | null, gallery: id[] }
 *
 * Saves where each image appears on the topic page (see lib/topic-image-slots).
 * Placed images become approved with an explicit sort_order; the hero is the
 * only featured image. Editorial images not placed are no longer on the page
 * (approved → suggested), so the admin layout is exactly what readers see.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { SLOTS, isPageCandidate, type Slot } from '@/lib/topic-image-slots';

// Gallery images sort after the inline slots, in the order given.
const GALLERY_SORT_BASE = 10;

export async function PUT(req: NextRequest) {
  const body = await req.json().catch(() => ({})) as {
    topic?: string;
    slots?: Partial<Record<Slot, string | null>>;
    gallery?: string[];
  };
  if (!body.topic || !body.slots) {
    return NextResponse.json({ error: 'topic and slots are required' }, { status: 400 });
  }

  const supabase = createServerSupabaseClient();
  const { data: images, error } = await supabase
    .from('topic_images')
    .select('id, status, featured, source, tier')
    .eq('topic', body.topic)
    .neq('status', 'rejected');
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const byId = new Map((images ?? []).map((i) => [i.id, i]));
  const placed = new Map<string, { sort_order: number; featured: boolean }>();
  SLOTS.forEach((slot, idx) => {
    const id = body.slots?.[slot];
    if (id) placed.set(id, { sort_order: idx, featured: slot === 'hero' });
  });
  (body.gallery ?? []).forEach((id, idx) => {
    if (!placed.has(id)) placed.set(id, { sort_order: GALLERY_SORT_BASE + idx, featured: false });
  });

  for (const id of placed.keys()) {
    const img = byId.get(id);
    if (!img) return NextResponse.json({ error: `Image ${id} not found for this topic` }, { status: 400 });
    if (!isPageCandidate(img)) return NextResponse.json({ error: 'Social graphics cannot be placed on the page' }, { status: 400 });
  }
  const heroId = body.slots.hero;
  if (heroId && byId.get(heroId)?.tier === 'illustration') {
    return NextResponse.json({ error: 'Illustrations cannot be the hero' }, { status: 400 });
  }

  const now = new Date().toISOString();
  const updates: PromiseLike<{ error: { message: string } | null }>[] = [];
  for (const img of images ?? []) {
    const p = placed.get(img.id);
    if (p) {
      updates.push(supabase.from('topic_images')
        .update({ status: 'approved', featured: p.featured, sort_order: p.sort_order, updated_at: now })
        .eq('id', img.id));
    } else if (img.featured || (img.status === 'approved' && isPageCandidate(img))) {
      updates.push(supabase.from('topic_images')
        .update({
          featured: false,
          ...(isPageCandidate(img) ? { status: 'suggested', sort_order: 0 } : {}),
          updated_at: now,
        })
        .eq('id', img.id));
    }
  }
  const results = await Promise.all(updates);
  const failed = results.find((r) => r.error);
  if (failed?.error) return NextResponse.json({ error: failed.error.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
