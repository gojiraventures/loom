/**
 * POST /api/admin/images/generate-hero  { topic, keywords?, referenceImage? }
 *
 * Generates house-style AI hero candidates for a topic (Grok prompts -> provider
 * fallback chain -> topic-images as 'suggested'). The generation core lives in
 * src/lib/media/hero-generator.ts so the backfill cron shares the exact path.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { generateHeroesForTopic, type ReferenceImage } from '@/lib/media/hero-generator';

export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const { error: authError } = await requireAdmin();
  if (authError) return authError;

  const { topic, keywords, referenceImage } = await req.json() as {
    topic?: string; keywords?: string; referenceImage?: string;
  };
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  let reference: ReferenceImage | null = null;
  if (referenceImage) {
    const m = referenceImage.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (m) reference = { mimeType: m[1], base64: m[2] };
  }

  const result = await generateHeroesForTopic(createServerSupabaseClient(), topic, { keywords, reference });
  if (result.error) return NextResponse.json({ error: result.error }, { status: result.error === 'Dossier not found' ? 404 : 500 });

  return NextResponse.json({
    ok: result.ok,
    generated: result.generated,
    prompts: result.prompts,
    images: result.images,
    ...(result.errors.length ? { errors: result.errors } : {}),
  });
}
