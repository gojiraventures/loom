import {saveArticle} from '@/app/api/admin/dossier/archive';
import {articleRevision} from '@/lib/article-revision';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { syncAnchorsForTopic } from '@/lib/media/anchor-sync';
import { isAboutOwnProcess, selfReferenceCount } from '@/lib/research/scope-gate';
import { autoFixEditorialFlags } from '@/lib/research/editorial/auto-fix';

// Auto-fix triages the QA flags against the final content via the model, which
// takes a handful of seconds per batch; give the publish request room for it.
export const maxDuration = 120;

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
    .select('*')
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
  const decision=content?.editorial_review?.operator;
  if (!content?.published && (!content?.synthesized_output || decision?.state!=='approved' ||
      decision.revision!==articleRevision(content) || (body as {revision?:string}).revision!==decision.revision)) {
    return NextResponse.json({error:'Approve the current article revision before publishing.'},{status:409});
  }

  const publishedAt=content.published&&content.published_at?content.published_at:now;

  // Close the loop: correct the QA panel's confirmed flags on the final content
  // before it goes live. Independent cross-family triage + fail-closed splice;
  // best-effort, so a failure never blocks publishing.
  const changes: Record<string, unknown> = { slug: cleanSlug, published: true, published_at: publishedAt };
  try {
    const fix = await autoFixEditorialFlags(topic.trim(), content.synthesized_output, content.editorial_review);
    if (fix.applied > 0 || fix.dismissed > 0) {
      changes.synthesized_output = content.synthesized_output;
      changes.editorial_review = content.editorial_review;
      console.log(`[publish] editorial auto-fix: ${fix.applied} applied, ${fix.dismissed} dismissed, ${fix.unmatched} unmatched (of ${fix.triaged})`);
    }
  } catch (err) {
    console.warn('[publish] editorial auto-fix failed (non-fatal):', err);
  }

  const {error}=await saveArticle(supabase,content,changes);
  if(error)return NextResponse.json({error:error.message},{status:error.status});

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
  const {data:row}=await supabase.from('topic_dossiers').select('*').eq('topic',topic.trim()).single();
  if(!row)return NextResponse.json({error:'Article unavailable'},{status:503});
  const {error}=await saveArticle(supabase,row,{published:false});
  if(error)return NextResponse.json({error:error.message},{status:error.status});
  return NextResponse.json({ ok: true });
}
