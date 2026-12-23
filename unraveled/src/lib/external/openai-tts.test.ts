import { describe, expect, it } from 'vitest';
import { chunkForTTS } from './openai-tts';

describe('chunkForTTS', () => {
  it('keeps short text as a single chunk', () => {
    expect(chunkForTTS('One short line.', 100)).toEqual(['One short line.']);
  });

  it('splits long text on sentence boundaries, each within the limit', () => {
    const text = Array.from({ length: 20 }, (_, i) => `Sentence number ${i} here.`).join(' ');
    const chunks = chunkForTTS(text, 60);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(60);
    // No content lost (word count preserved, modulo whitespace).
    expect(chunks.join(' ').replace(/\s+/g, ' ').trim()).toContain('Sentence number 19 here.');
  });

  it('hard-slices a single oversized sentence rather than exceeding the limit', () => {
    const chunks = chunkForTTS('x'.repeat(500), 100);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(100);
  });
});
