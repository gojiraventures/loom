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
 * Auth: OPENAI_API_KEY. The /v1/images/generations endpoint returns base64 in
 * data[0].b64_json (gpt-image) or a URL we download (dall-e); no response_format
 * is sent (gpt-image rejects it).
 */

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

function buildBody(model: string, prompt: string): Record<string, unknown> {
  // No response_format: gpt-image-* rejects it, and the current images endpoint
  // rejects it for dall-e too. We handle BOTH a returned URL and base64 below, so
  // it's unnecessary either way.
  return { model, prompt, n: 1, size: '1024x1024' };
}

async function callOnce(model: string, prompt: string): Promise<OpenAIImageResult> {
  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(buildBody(model, prompt)),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`OpenAI image API ${res.status}: ${text.slice(0, 300)}`);
    // Mark model-access errors so the caller can fall back to a usable model.
    (err as Error & { modelError?: boolean }).modelError =
      res.status === 400 && /does not exist|model|not have access|must be verified/i.test(text);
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

export async function generateOpenAIImage(prompt: string): Promise<OpenAIImageResult> {
  if (!API_KEY) throw new Error('OPENAI_API_KEY is not set');
  try {
    return await callOnce(MODEL, prompt);
  } catch (err) {
    const modelError = (err as Error & { modelError?: boolean }).modelError;
    if (modelError && MODEL !== FALLBACK_MODEL) {
      console.warn(`[openai-image] model "${MODEL}" unavailable (${err instanceof Error ? err.message : ''}); falling back to ${FALLBACK_MODEL}`);
      return await callOnce(FALLBACK_MODEL, prompt);
    }
    throw err;
  }
}
