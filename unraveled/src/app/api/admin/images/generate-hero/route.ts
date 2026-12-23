/**
 * POST /api/admin/images/generate-hero
 *
 * Body: { topic: string }
 *
 * Flow:
 *   1. Load dossier (title, driving_question, synthesized_output/summary)
 *   2. Grok generates 4 image prompts (Literal, Symbolic, Environmental, Detail)
 *   3. Calls xAI Grok Imagine for each prompt — sequentially to respect rate limits
 *   4. Uploads each image to Supabase Storage (topic-images bucket)
 *   5. Inserts into topic_images with source='grok_generated', status='suggested'
 *
 * Returns: { ok, generated, prompts, images, errors? }
 */

import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { requireAdmin } from '@/lib/auth';
import { generateHeroPrompts } from '@/lib/media/hero-prompt-generator';
import { generateGeminiImage, isGeminiImageAvailable, type ReferenceImage } from '@/lib/external/gemini-image';
import { generateImage as generateGrokImage, isGrokAvailable } from '@/lib/external/grok-image';
import { generateOpenAIImage, isOpenAIImageAvailable } from '@/lib/external/openai-image';

export const maxDuration = 300;

type ImageBackend = 'gemini' | 'openai' | 'grok';

/**
 * Hero image generation with provider fallback. Order is configurable via
 * HERO_IMAGE_BACKENDS (comma list; default "gemini,openai,grok") so a provider
 * outage (e.g. Gemini out of credits -> 403) never stops hero generation. Only
 * Gemini uses the reference image; OpenAI (gpt-image, OPENAI_IMAGE_MODEL) and
 * Grok Imagine are prompt-only. Claude is NOT a backend — it does not generate
 * images. Each backend is skipped when its key is missing.
 */
async function generateHeroImage(
  prompt: string,
  reference: ReferenceImage | null,
): Promise<{ buffer: Buffer; mimeType: string; backend: ImageBackend }> {
  const available: Record<ImageBackend, boolean> = {
    gemini: isGeminiImageAvailable(),
    openai: isOpenAIImageAvailable(),
    grok: isGrokAvailable(),
  };
  const gen: Record<ImageBackend, () => Promise<{ buffer: Buffer; mimeType: string }>> = {
    gemini: () => generateGeminiImage(prompt, reference),
    openai: () => generateOpenAIImage(prompt),
    grok: async () => ({ buffer: (await generateGrokImage(prompt)).buffer, mimeType: 'image/png' }),
  };

  const order = (process.env.HERO_IMAGE_BACKENDS ?? 'gemini,openai,grok')
    .split(',').map((s) => s.trim()).filter((s): s is ImageBackend => s === 'gemini' || s === 'openai' || s === 'grok')
    .filter((b) => available[b]);
  if (order.length === 0) throw new Error('No image backend available (set GOOGLE_AI_API_KEY, OPENAI_API_KEY, or XAI_IMAGE_API_KEY)');

  const errors: string[] = [];
  for (const backend of order) {
    try {
      const r = await gen[backend]();
      if (errors.length) console.warn(`[generate-hero] used ${backend} after fallback: ${errors.join('; ')}`);
      return { ...r, backend };
    } catch (err) {
      errors.push(`${backend}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`All image backends failed — ${errors.join('; ')}`);
}

const BACKEND_META: Record<ImageBackend, { source: string; vendor: string; author: string }> = {
  gemini: { source: 'gemini_generated', vendor: 'Google Gemini', author: 'Gemini 3 Pro Image / Google' },
  openai: { source: 'openai_generated', vendor: 'OpenAI', author: `OpenAI ${process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-1'}` },
  grok: { source: 'grok_generated', vendor: 'xAI Grok Imagine', author: 'Grok Imagine / xAI' },
};

export async function POST(req: NextRequest) {
  const { error: authError } = await requireAdmin();
  if (authError) return authError;

  const { topic, keywords, referenceImage } = await req.json() as {
    topic?: string;
    keywords?: string;
    referenceImage?: string; // data URL: data:image/...;base64,XXXX
  };
  if (!topic) return NextResponse.json({ error: 'topic required' }, { status: 400 });

  // Parse an optional reference image (data URL) into a Gemini ReferenceImage.
  let reference: ReferenceImage | null = null;
  if (referenceImage) {
    const m = referenceImage.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (m) reference = { mimeType: m[1], base64: m[2] };
  }

  const supabase = createServerSupabaseClient();

  // Load dossier
  const { data: dossier, error: dossierError } = await supabase
    .from('topic_dossiers')
    .select('title, driving_question, synthesized_output, summary')
    .eq('topic', topic)
    .single();

  if (dossierError || !dossier) {
    return NextResponse.json({ error: 'Dossier not found' }, { status: 404 });
  }

  const title = (dossier.title as string | null) ?? topic;
  const drivingQuestion = dossier.driving_question as string | null;

  // Build article summary from synthesized_output or fall back to summary
  const synOutput = dossier.synthesized_output as Record<string, unknown> | null;
  const articleSummary =
    (synOutput?.executive_summary as string | undefined) ??
    (synOutput?.synthesis as string | undefined) ??
    (dossier.summary as string | null) ??
    title;

  // Step 1 — Generate prompts with Grok
  let prompts;
  try {
    prompts = await generateHeroPrompts(topic, title, drivingQuestion, articleSummary, keywords);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[generate-hero] prompt generation failed:', msg);
    return NextResponse.json({ error: `Prompt generation failed: ${msg}` }, { status: 500 });
  }
  if (prompts.length === 0) {
    return NextResponse.json({ error: 'Grok returned no prompts — check XAI_IMAGE_API_KEY and model availability' }, { status: 500 });
  }

  // Step 2 — Generate images sequentially (xAI rate limits)
  const results: { id: string; url: string; type: string; prompt: string }[] = [];
  const errors: string[] = [];

  for (const heroPrompt of prompts) {
    try {
      const imageResult = await generateHeroImage(heroPrompt.prompt, reference);
      const backend = imageResult.backend;

      // Upload to Supabase Storage
      const imageBytes = imageResult.buffer;
      const ext = imageResult.mimeType.includes('png') ? 'png' : 'jpg';
      const slug = topic.replace(/[^a-z0-9-]/gi, '_');
      const storagePath = `${slug}/ai_${heroPrompt.type}_${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('topic-images')
        .upload(storagePath, imageBytes, { contentType: imageResult.mimeType, upsert: false });

      if (uploadError) {
        errors.push(`${heroPrompt.type}: upload failed — ${uploadError.message}`);
        continue;
      }

      const { data: { publicUrl } } = supabase.storage
        .from('topic-images')
        .getPublicUrl(storagePath);

      // Insert into topic_images
      const { data: inserted, error: dbError } = await supabase
        .from('topic_images')
        .insert({
          topic,
          source: BACKEND_META[backend].source,
          search_query: heroPrompt.type,
          title: `${heroPrompt.label} — AI Hero${reference && backend === 'gemini' ? ' (ref)' : ''}`,
          description: heroPrompt.prompt,
          image_url: publicUrl,
          thumbnail_url: publicUrl,
          source_page_url: null,
          license: 'AI Generated',
          license_url: null,
          attribution: `Generated by ${BACKEND_META[backend].vendor} for UnraveledTruth.com`,
          author: BACKEND_META[backend].author,
          date_created: new Date().toISOString().slice(0, 10),
          width: 1024,
          height: 1024,
          mime_type: imageResult.mimeType,
          quality_score: 0.85,
          status: 'suggested',
          featured: false,
          gemini_verdict: null,
          gemini_caption: null,
          gemini_literal: heroPrompt.prompt,
          updated_at: new Date().toISOString(),
        })
        .select('id')
        .single();

      if (dbError) {
        errors.push(`${heroPrompt.type}: DB error — ${dbError.message}`);
        await supabase.storage.from('topic-images').remove([storagePath]);
        continue;
      }

      results.push({ id: inserted.id, url: publicUrl, type: heroPrompt.type, prompt: heroPrompt.prompt });
    } catch (err) {
      errors.push(`${heroPrompt.type}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return NextResponse.json({
    ok: results.length > 0,
    generated: results.length,
    prompts: prompts.map((p) => ({ type: p.type, label: p.label, prompt: p.prompt })),
    images: results,
    ...(errors.length > 0 ? { errors } : {}),
  });
}
