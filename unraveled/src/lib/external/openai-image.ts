/**
 * OpenAI image generation — hero/social fallback.
 *
 * Default model is dall-e-3 because it works on any OpenAI account; the newer
 * gpt-image-1 / GPT-Image-2.6 models require OpenAI ORG VERIFICATION and return
 * "model does not exist" otherwise. Set OPENAI_IMAGE_MODEL to a gpt-image id once
 * the org is verified for higher fidelity; if that model is rejected we fall back
 * to dall-e-3 automatically so generation never dies on a model-access error.
 *
 * Auth: OPENAI_API_KEY. Param shape differs by family: gpt-image-* returns base64
 * natively (no response_format), dall-e-* needs response_format: b64_json.
 */

const API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_IMAGE_MODEL ?? 'dall-e-3';
const FALLBACK_MODEL = 'dall-e-3';

export interface OpenAIImageResult {
  buffer: Buffer;
  mimeType: string;
}

export function isOpenAIImageAvailable(): boolean {
  return !!API_KEY;
}

function buildBody(model: string, prompt: string): Record<string, unknown> {
  const isGptImage = model.startsWith('gpt-image');
  return {
    model, prompt, n: 1, size: '1024x1024',
    // gpt-image-* returns b64_json by default and ERRORS if response_format is sent;
    // dall-e-* must be asked for b64_json explicitly.
    ...(isGptImage ? {} : { response_format: 'b64_json' }),
  };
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
