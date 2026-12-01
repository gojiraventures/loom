import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { syncAnchorsForTopic } from '@/lib/media/anchor-sync';
import { isAboutOwnProcess, selfReferenceCount } from '@/lib/research/scope-gate';

// POST /api/admin/publish  { topic, slug }
export async function POST(req: NextRequest) {
  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }

  const { topic, slug } = body as Record<string, unknown>;
  if (typeof topic !== 'string' || !topic.trim())
    return NextResponse.json({ error: 'topic is required' }, { status: 400 });
  if (typeof slug !== 'string' || !slug.trim())
    return NextResponse.json({ error: 'slug is required' }, { status: 400 });

  // Validate slug format
  const cleanSlug = slug.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
  if (!cleanSlug)
    return NextResponse.json({ error: 'slug is invalid' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const now = new Date().toISOString();

  // Never publish an article whose subject is our own research process
  // (agents declining the topic) instead of the topic itself.
  const { data: content } = await supabase
    .from('topic_dossiers')
    .select('synthesized_output, editorial_review')
    .eq('topic', topic.trim())
    .maybeSingle();
  // Nothing goes live without passing the QA loop (facts, truncation, internals, sources).
  if ((content?.editorial_review as { status?: string } | null)?.status !== 'passed') {
    return NextResponse.json({
      error: 'Blocked: this article has not passed the quality check. Run it from Review & publish and fix what it reports.',
    }, { status: 422 });
  }
  if (isAboutOwnProcess(content?.synthesized_output ?? null)) {
    return NextResponse.json({
      error: `Blocked: this article is about our research agents rather than the topic (${selfReferenceCount(content?.synthesized_output ?? null)} mentions of agents/pipeline in the summary and findings). Re-research it with a better-suited approach before publishing.`,
    }, { status: 422 });
  }

  // Re-publishing (the "Update" button) keeps the original publish date.
  const { data: existing } = await supabase
    .from('topic_dossiers')
    .select('published, published_at')
    .eq('topic', topic.trim())
    .maybeSingle();
  const publishedAt = existing?.published && existing.published_at ? existing.published_at : now;
  const { error } = await supabase
    .from('topic_dossiers')
    .update({ slug: cleanSlug, published: true, published_at: publishedAt, updated_at: now })
    .eq('topic', topic.trim());

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Auto-attach anchor media for this topic
  try {
    await syncAnchorsForTopic(topic.trim());
  } catch (err) {
    console.warn('[publish] anchor sync failed (non-fatal):', err);
  }

  return NextResponse.json({ slug: cleanSlug, url: `/topics/${cleanSlug}` });
}

// POST /api/admin/publish  { topic, published: false } → unpublish
export async function DELETE(req: NextRequest) {
  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 });
  }
  const { topic } = body as Record<string, unknown>;
  if (typeof topic !== 'string') return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { error } = await supabase
    .from('topic_dossiers')
    .update({ published: false, updated_at: new Date().toISOString() })
    .eq('topic', topic.trim());

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
