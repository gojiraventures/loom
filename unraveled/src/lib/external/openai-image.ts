/**
 * OpenAI image generation — hero/social fallback.
 *
 * Default model is gpt-image-2.5-sunburst (the high-fidelity GPT Image model per
 * the OpenAI docs). GPT Image models require OpenAI API ORGANIZATION VERIFICATION
 * (developer console) and return "model does not exist" until the org is verified
 * — so if the configured model is rejected we automatically fall back to dall-e-3,
 * which works on any account. Override with OPENAI_IMAGE_MODEL (e.g. a
 * gpt-image-2.6 variant, or dall-e-3 to force the unverified-safe path).
 *
 * Reference image: when one is supplied we call /v1/images/edits (multipart) with
 * the reference as the input image, so the result is guided by it. gpt-image-*
 * supports this; dall-e-3 does NOT support edits, so if the gpt-image model is
 * unavailable we generate from the prompt alone (the reference can't be honored).
 *
 * Auth: OPENAI_API_KEY. Both endpoints return base64 in data[0].b64_json
 * (gpt-image) or a URL we download (dall-e); no response_format is sent (rejected).
 */
import type { ReferenceImage } from './gemini-image';

const API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-2.5-sunburst';
const FALLBACK_MODEL = 'dall-e-3';

export interface OpenAIImageResult {
  buffer: Buffer;
  mimeType: string;
}

export function isOpenAIImageAvailable(): boolean {
  return !!API_KEY;
}

/** Shared response handling: tag model-access errors so the caller can fall back. */
async function parseImageResponse(res: Response): Promise<OpenAIImageResult> {
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`OpenAI image API ${res.status}: ${text.slice(0, 300)}`) as Error & { modelError?: boolean };
    err.modelError = res.status === 400 && /does not exist|model|not have access|must be verified/i.test(text);
    throw err;
  }
  const data = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
  const item = data.data?.[0];
  if (!item) throw new Error('OpenAI returned empty data array');
  if (item.b64_json) return { buffer: Buffer.from(item.b64_json, 'base64'), mimeType: 'image/png' };
  if (item.url) {
    const img = await fetch(item.url, { signal: AbortSignal.timeout(60_000) });
    if (!img.ok) throw new Error(`Failed to download OpenAI image: ${img.status}`);
    return { buffer: Buffer.from(await img.arrayBuffer()), mimeType: img.headers.get('content-type') ?? 'image/png' };
  }
  throw new Error('OpenAI returned no image data');
}

/** Text -> image (no reference). */
async function callGenerate(model: string, prompt: string): Promise<OpenAIImageResult> {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    // No response_format: gpt-image-* rejects it (and it's unneeded — we read both forms).
    body: JSON.stringify({ model, prompt, n: 1, size: '1024x1024' }),
    signal: AbortSignal.timeout(120_000),
  });
  return parseImageResponse(res);
}

/** Reference-guided generation via the edits endpoint (multipart form). */
async function callEdit(model: string, prompt: string, reference: ReferenceImage): Promise<OpenAIImageResult> {
  const mime = reference.mimeType || 'image/png';
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  form.append('n', '1');
  form.append('size', '1024x1024');
  form.append('image', new Blob([Buffer.from(reference.base64, 'base64')], { type: mime }), `reference.${ext}`);
  const res = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    // Content-Type is set automatically (with the multipart boundary) from the FormData body.
    headers: { Authorization: `Bearer ${API_KEY}` },
    body: form,
    signal: AbortSignal.timeout(180_000),
  });
  return parseImageResponse(res);
}

export async function generateOpenAIImage(prompt: string, reference?: ReferenceImage | null): Promise<OpenAIImageResult> {
  if (!API_KEY) throw new Error('OPENAI_API_KEY is not set');

  if (reference?.base64) {
    try {
      return await callEdit(MODEL, prompt, reference);
    } catch (err) {
      // dall-e-3 can't do edits; if the gpt-image model is unavailable, generate
      // from the prompt alone rather than failing (the reference can't be honored).
      if ((err as Error & { modelError?: boolean }).modelError) {
        console.warn(`[openai-image] edits model "${MODEL}" unavailable (${err instanceof Error ? err.message : ''}); generating without reference on ${FALLBACK_MODEL}`);
        return await callGenerate(FALLBACK_MODEL, prompt);
      }
      throw err;
    }
  }

  try {
    return await callGenerate(MODEL, prompt);
  } catch (err) {
    if ((err as Error & { modelError?: boolean }).modelError && MODEL !== FALLBACK_MODEL) {
      console.warn(`[openai-image] model "${MODEL}" unavailable (${err instanceof Error ? err.message : ''}); falling back to ${FALLBACK_MODEL}`);
      return await callGenerate(FALLBACK_MODEL, prompt);
    }
    throw err;
  }
}
