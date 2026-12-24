/**
 * Hero image generation core — shared by the admin route and the backfill cron.
 *
 * Generates the house-style hero prompts (Grok) and renders each via a provider
 * fallback chain (HERO_IMAGE_BACKENDS, default gemini,openai,grok) so a single
 * provider outage (e.g. Gemini out of credits -> 403) never stops generation.
 * Claude is NOT a backend — it does not generate images. Each image is uploaded
 * to the topic-images bucket and inserted as a 'suggested' candidate (never
 * auto-featured — a human or visual-QA promotes one).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';
import { generateHeroPrompts } from '@/lib/media/hero-prompt-generator';
import { generateGeminiImage, isGeminiImageAvailable, type ReferenceImage } from '@/lib/external/gemini-image';
import { generateImage as generateGrokImage, isGrokAvailable } from '@/lib/external/grok-image';
import { generateOpenAIImage, isOpenAIImageAvailable } from '@/lib/external/openai-image';

export type { ReferenceImage };

export type ImageBackend = 'gemini' | 'openai' | 'grok';

export async function generateHeroImage(
  prompt: string,
  reference: ReferenceImage | null,
): Promise<{ buffer: Buffer; mimeType: string; backend: ImageBackend }> {
  const available: Record<ImageBackend, boolean> = {
    gemini: isGeminiImageAvailable(), openai: isOpenAIImageAvailable(), grok: isGrokAvailable(),
  };
  const gen: Record<ImageBackend, () => Promise<{ buffer: Buffer; mimeType: string }>> = {
    gemini: () => generateGeminiImage(prompt, reference),
    openai: () => generateOpenAIImage(prompt, reference),
    grok: async () => ({ buffer: (await generateGrokImage(prompt)).buffer, mimeType: 'image/png' }),
  };
  const order = (process.env.HERO_IMAGE_BACKENDS ?? 'gemini,openai,grok')
    .split(',').map((s) => s.trim())
    .filter((s): s is ImageBackend => s === 'gemini' || s === 'openai' || s === 'grok')
    .filter((b) => available[b]);
  if (order.length === 0) throw new Error('No image backend available (set GOOGLE_AI_API_KEY, OPENAI_API_KEY, or XAI_IMAGE_API_KEY)');

  const errors: string[] = [];
  for (const backend of order) {
    try {
      const r = await gen[backend]();
      if (errors.length) console.warn(`[hero] used ${backend} after fallback: ${errors.join('; ')}`);
      return { ...r, backend };
    } catch (err) {
      errors.push(`${backend}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  throw new Error(`All image backends failed — ${errors.join('; ')}`);
}

export const BACKEND_META: Record<ImageBackend, { source: string; vendor: string; author: string }> = {
  gemini: { source: 'gemini_generated', vendor: 'Google Gemini', author: 'Gemini 3 Pro Image / Google' },
  openai: { source: 'openai_generated', vendor: 'OpenAI', author: `OpenAI ${process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2.5-sunburst'}` },
  grok: { source: 'grok_generated', vendor: 'xAI Grok Imagine', author: 'Grok Imagine / xAI' },
};

export interface HeroGenResult {
  ok: boolean;
  generated: number;
  prompts: { type: string; label: string; prompt: string }[];
  images: { id: string; url: string; type: string; prompt: string }[];
  errors: string[];
  error?: string;
}

/** Generate the full set of AI hero candidates (suggested, not featured) for a topic. */
export async function generateHeroesForTopic(
  supabase: SupabaseClient,
  topic: string,
  opts: { keywords?: string; reference?: ReferenceImage | null } = {},
): Promise<HeroGenResult> {
  const reference = opts.reference ?? null;
  const empty = { ok: false, generated: 0, prompts: [], images: [], errors: [] as string[] };

  const { data: dossier, error: dossierError } = await supabase
    .from('topic_dossiers')
    .select('title, driving_question, synthesized_output, summary, published')
    .eq('topic', topic)
    .single();
  // The database would reject the new images anyway; stop before paying for them.
  if (dossier?.published && await switchOn('content_freeze')) {
    return { ...empty, errors: [PAUSED_MESSAGES.content_freeze] };
  }
  if (dossierError || !dossier) return { ...empty, error: 'Dossier not found' };

  const title = (dossier.title as string | null) ?? topic;
  const synOutput = dossier.synthesized_output as Record<string, unknown> | null;
  const articleSummary =
    (synOutput?.executive_summary as string | undefined) ??
    (synOutput?.synthesis as string | undefined) ??
    (dossier.summary as string | null) ?? title;

  let prompts: { type: string; label: string; prompt: string }[];
  try {
    prompts = await generateHeroPrompts(topic, title, dossier.driving_question as string | null, articleSummary, opts.keywords);
  } catch (err) {
    return { ...empty, error: `Prompt generation failed: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (prompts.length === 0) return { ...empty, error: 'No prompts generated (check XAI_IMAGE_API_KEY)' };

  const images: HeroGenResult['images'] = [];
  const errors: string[] = [];

  for (const heroPrompt of prompts) {
    try {
      const img = await generateHeroImage(heroPrompt.prompt, reference);
      const ext = img.mimeType.includes('png') ? 'png' : 'jpg';
      const slug = topic.replace(/[^a-z0-9-]/gi, '_');
      const storagePath = `${slug}/ai_${heroPrompt.type}_${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from('topic-images')
        .upload(storagePath, img.buffer, { contentType: img.mimeType, upsert: false });
      if (uploadError) { errors.push(`${heroPrompt.type}: upload failed — ${uploadError.message}`); continue; }

      const { data: { publicUrl } } = supabase.storage.from('topic-images').getPublicUrl(storagePath);
      const { data: inserted, error: dbError } = await supabase
        .from('topic_images')
        .insert({
          topic,
          source: BACKEND_META[img.backend].source,
          search_query: heroPrompt.type,
          title: `${heroPrompt.label} — AI Hero${reference && (img.backend === 'gemini' || img.backend === 'openai') ? ' (ref)' : ''}`,
          description: heroPrompt.prompt,
          image_url: publicUrl, thumbnail_url: publicUrl, source_page_url: null,
          license: 'AI Generated', license_url: null,
          attribution: `Generated by ${BACKEND_META[img.backend].vendor} for UnraveledTruth.com`,
          author: BACKEND_META[img.backend].author,
          date_created: new Date().toISOString().slice(0, 10),
          width: 1024, height: 1024, mime_type: img.mimeType, quality_score: 0.85,
          status: 'suggested', featured: false,
          gemini_verdict: null, gemini_caption: null, gemini_literal: heroPrompt.prompt,
          updated_at: new Date().toISOString(),
        })
        .select('id')
        .single();
      if (dbError) {
        errors.push(`${heroPrompt.type}: DB error — ${dbError.message}`);
        await supabase.storage.from('topic-images').remove([storagePath]);
        continue;
      }
      images.push({ id: inserted.id as string, url: publicUrl, type: heroPrompt.type, prompt: heroPrompt.prompt });
    } catch (err) {
      errors.push(`${heroPrompt.type}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { ok: images.length > 0, generated: images.length, prompts, images, errors };
}
