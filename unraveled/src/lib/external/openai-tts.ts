/**
 * OpenAI text-to-speech — single-voice audio fallback.
 *
 * Used when the primary (Gemini multi-speaker) TTS is unavailable (e.g. out of
 * credits). OpenAI TTS is single-voice and caps input at ~4096 chars/request, so
 * long scripts are chunked on sentence boundaries and the MP3 parts concatenated.
 * Auth: OPENAI_API_KEY. Model/voice via OPENAI_TTS_MODEL / OPENAI_TTS_VOICE.
 */

const API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts';
const VOICE = process.env.OPENAI_TTS_VOICE ?? 'onyx';
const MAX_CHARS = 3800; // under the 4096 hard limit, with headroom

export function isOpenAITTSAvailable(): boolean {
  return !!API_KEY;
}

/** Split text into <= MAX_CHARS chunks, breaking on sentence/paragraph boundaries. */
export function chunkForTTS(text: string, max = MAX_CHARS): string[] {
  const pieces = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const chunks: string[] = [];
  let cur = '';
  for (const p of pieces) {
    const piece = p.length > max ? p.slice(0, max) : p;
    if ((cur + ' ' + piece).trim().length > max) {
      if (cur) chunks.push(cur.trim());
      cur = piece;
    } else {
      cur = (cur ? cur + ' ' : '') + piece;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.length ? chunks : [text.slice(0, max)];
}

async function speak(input: string): Promise<Buffer> {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, voice: VOICE, input, response_format: 'mp3' }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`OpenAI TTS ${res.status}: ${text.slice(0, 300)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Synthesize `text` to a single MP3 buffer (chunked + concatenated). */
export async function generateOpenAITTS(text: string): Promise<Buffer> {
  if (!API_KEY) throw new Error('OPENAI_API_KEY is not set');
  const chunks = chunkForTTS(text);
  const buffers: Buffer[] = [];
  for (const chunk of chunks) buffers.push(await speak(chunk));
  return Buffer.concat(buffers);
}
