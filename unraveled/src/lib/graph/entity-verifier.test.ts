import { describe, expect, it } from 'vitest';
import { verifyEntities, parseDisambiguation, disambiguateMatch } from './entity-verifier';

describe('verifyEntities — fail-safe', () => {
  it('returns one verdict per candidate', async () => {
    const saved = { g: process.env.GOOGLE_AI_API_KEY, q: process.env.GROQ_API_KEY, o: process.env.OPENAI_API_KEY };
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const verdicts = await verifyEntities('göbekli-tepe', [
        { name: 'Klaus Schmidt', type: 'person', role_in_topic: 'archaeologist who excavated the site', relationship_to_topic: 'lead excavator', evidence: ['Klaus Schmidt began excavations at Göbekli Tepe in 1995.'] },
        { name: 'mainstream archaeology', type: 'institution', role_in_topic: 'field consensus', relationship_to_topic: 'acknowledged the challenge', evidence: [] },
      ]);
      // With no provider configured, every verdict is 'hold' — NEVER auto-confirm an unchecked entity.
      expect(verdicts).toHaveLength(2);
      for (const v of verdicts) {
        expect(v.verdict).toBe('hold');
        expect(v.checked_by).toBeNull();
      }
    } finally {
      if (saved.g !== undefined) process.env.GOOGLE_AI_API_KEY = saved.g;
      if (saved.q !== undefined) process.env.GROQ_API_KEY = saved.q;
      if (saved.o !== undefined) process.env.OPENAI_API_KEY = saved.o;
    }
  });

  it('returns [] for no candidates without calling anything', async () => {
    expect(await verifyEntities('x', [])).toEqual([]);
  });
});

describe('parseDisambiguation — defaults to uncertain, never silently same', () => {
  it('reads a clean verdict', () => {
    expect(parseDisambiguation('{"verdict":"same","reason":"both the Gobekli Tepe archaeologist"}')).toBe('same');
    expect(parseDisambiguation('{"verdict":"different","reason":"economist vs archaeologist"}')).toBe('different');
  });
  it('extracts JSON embedded in prose', () => {
    expect(parseDisambiguation('Here is my answer:\n{"verdict":"different"}\nDone.')).toBe('different');
  });
  it('falls back to uncertain on junk, empty, or a bad verdict', () => {
    expect(parseDisambiguation('not json')).toBe('uncertain');
    expect(parseDisambiguation('')).toBe('uncertain');
    expect(parseDisambiguation('{"verdict":"maybe"}')).toBe('uncertain');
  });
});

describe('disambiguateMatch — fail-safe', () => {
  it('returns uncertain (never same) when no provider is configured', async () => {
    const saved = { g: process.env.GOOGLE_AI_API_KEY, q: process.env.GROQ_API_KEY, o: process.env.OPENAI_API_KEY };
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.GROQ_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      const r = await disambiguateMatch({
        name: 'Klaus Schmidt',
        existing: { short_bio: 'German economist specializing in behavioral economics and game theory.' },
        candidate: { role_in_topic: 'archaeologist who excavated Göbekli Tepe', relationship_to_topic: 'lead excavator', topic: 'göbekli-tepe' },
      });
      expect(r.verdict).toBe('uncertain');
      expect(r.checked_by).toBeNull();
    } finally {
      if (saved.g !== undefined) process.env.GOOGLE_AI_API_KEY = saved.g;
      if (saved.q !== undefined) process.env.GROQ_API_KEY = saved.q;
      if (saved.o !== undefined) process.env.OPENAI_API_KEY = saved.o;
    }
  });
});
