/**
 * OpenAI image generation — hero/social fallback.
 *
 * Uses gpt-image-1 (override with OPENAI_IMAGE_MODEL). Text-to-image via the
 * same plain-fetch + Bearer pattern the rest of the codebase uses for OpenAI
 * (no SDK dependency). Auth: OPENAI_API_KEY (already configured in prod).
 */

const API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_IMAGE_MODEL ?? 'gpt-image-1';

export interface OpenAIImageResult {
  buffer: Buffer;
  mimeType: string;
}

export function isOpenAIImageAvailable(): boolean {
  return !!API_KEY;
}

export async function generateOpenAIImage(prompt: string): Promise<OpenAIImageResult> {
  if (!API_KEY) throw new Error('OPENAI_API_KEY is not set');

  const res = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt, n: 1, size: '1024x1024' }),
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenAI image API ${res.status}: ${text.slice(0, 400)}`);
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
