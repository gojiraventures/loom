import {saveArticle} from '@/app/api/admin/dossier/archive';
import {articleRevision} from '@/lib/article-revision';
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';

// GET /api/admin/dossier?topic=xxx
export async function GET(req: NextRequest) {
  const topic = req.nextUrl.searchParams.get('topic');
  if (!topic) return NextResponse.json({ error: 'topic param required' }, { status: 400 });

  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('topic_dossiers')
    .select('*')
    .eq('topic', topic)
    .single();

  if (error) return NextResponse.json({ error: error.message }, { status: 404 });
  return NextResponse.json({ dossier: {...data,revision:articleRevision(data)} });
}

// PATCH /api/admin/dossier
// Accepts: { topic, featured? } or { topic, selected_components? } or { topic, driving_question? }
export async function PATCH(req: NextRequest) {
  const body = await req.json() as {
    topic: string;
    revision?:string;
    featured?: boolean;
    selected_components?: unknown[];
    driving_question?: string;
    slug?: string;
    related_slugs?: string[];
  };
  const { topic } = body;
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  const updates: Record<string, unknown> = {};
  if (typeof body.featured === 'boolean') updates.featured = body.featured;
  if (Array.isArray(body.selected_components)) updates.selected_components = body.selected_components;
  if (typeof body.driving_question === 'string') updates.driving_question = body.driving_question.trim() || null;
  if (Array.isArray(body.related_slugs)) {
    updates.related_slugs = [...new Set(body.related_slugs.map((s) => String(s).trim().replace(/^.*\/topics\//, '').replace(/[?#].*$/, '')).filter(Boolean))];
  }
  if (typeof body.slug === 'string') {
    // Same normalization as /api/admin/publish. Saving a slug never publishes.
    const cleanSlug = body.slug.trim().toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
    if (!cleanSlug) return NextResponse.json({ error: 'slug is invalid' }, { status: 400 });
    updates.slug = cleanSlug;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
  }

  const supabase = createServerSupabaseClient();
  const {data:row,error:loadError}=await supabase.from('topic_dossiers').select('*').eq('topic',topic).single();
  if(loadError||!row)return NextResponse.json({error:'Article unavailable'},{status:503});
  if(body.revision&&body.revision!==articleRevision(row))return NextResponse.json({error:'Article changed. Reload before saving.'},{status:409});
  const {error,data}=await saveArticle(supabase,row,updates);
  if(error)return NextResponse.json({error:error.message},{status:error.status});
  return NextResponse.json({ ok:true,revision:articleRevision(data), ...updates });
}
