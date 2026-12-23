import { describe, expect, it } from 'vitest';
import { acceptable, resolvePath, sanitizeEdit } from './apply-flags-semantic';

describe('sanitizeEdit — never let editor commentary into content', () => {
  it('strips the exact "Here is the field unchanged:" leak that hit Göbekli Tepe', () => {
    const polluted = "The correction is already present in the current text. Here is the field unchanged:\n\nSometime around 9600 BCE, hunter-gatherers quarried limestone pillars.";
    expect(sanitizeEdit(polluted)).toBe('Sometime around 9600 BCE, hunter-gatherers quarried limestone pillars.');
  });
  it('strips "Here is the corrected field:" and code fences', () => {
    expect(sanitizeEdit('```\nHere is the corrected field: The real prose stands here.\n```'))
      .toBe('The real prose stands here.');
  });
  it('returns clean prose unchanged', () => {
    const clean = 'Layer III is generally placed in the 10th millennium BCE, although radiocarbon results vary.';
    expect(sanitizeEdit(clean)).toBe(clean);
  });
  it('recovers content after a "No change is needed." prefix + blank line (no wrapper)', () => {
    const polluted = 'The correction requested is already present in the current text, the final sentence already reads "x". No change is needed.\n\nAcross diverse Native American traditions, little people are described as small humanoid beings.';
    expect(sanitizeEdit(polluted)).toBe('Across diverse Native American traditions, little people are described as small humanoid beings.');
  });
  it('recovers triple-quote-wrapped content after multi-paragraph commentary', () => {
    const polluted = 'Looking at the corrections:\n\n1. The text already says "spirits".\n2. I will delete the broad claim.\n\nCorrected text:\n\n"""Siberian shamanic traditions describe a world inhabited by spirits and masters of nature."""';
    expect(sanitizeEdit(polluted)).toBe('Siberian shamanic traditions describe a world inhabited by spirits and masters of nature.');
  });
  it('leaves prose untouched when a trigger phrase appears only past the opening window', () => {
    const clean = 'The Kayapó people of the Brazilian Amazon traditionally construct their villages in a large circle, with a central men’s house representing the hub of the universe. This circular layout is a physical representation of their social organization and cosmology, and the village itself functions as a living diagram of the cosmos. Across many generations no changes were needed.';
    expect(sanitizeEdit(clean)).toBe(clean);
  });
  it('rejects output that is pure commentary (no real content)', () => {
    expect(sanitizeEdit('No changes were needed.')).toBeNull();
    expect(sanitizeEdit('I have left the field unchanged as it is already correct.')).toBeNull();
  });
  it('returns null for empty/null', () => {
    expect(sanitizeEdit('')).toBeNull();
    expect(sanitizeEdit(null)).toBeNull();
  });
});

describe('resolvePath — matches the flag section paths', () => {
  const synth = {
    skeptic_case: 'top-level string',
    jaw_drop_layers: [{ content: 'zero' }, { content: 'one' }],
    faith_perspectives: { 'Māori': 'a perspective', 'Order of Calatrava': 'another' },
  } as Record<string, unknown>;

  it('resolves a top-level field', () => {
    const pk = resolvePath(synth, 'skeptic_case')!;
    expect(pk.parent[pk.key]).toBe('top-level string');
  });
  it('resolves an array-index path', () => {
    const pk = resolvePath(synth, 'jaw_drop_layers.1.content')!;
    expect(pk.parent[pk.key]).toBe('one');
  });
  it('resolves an object-key path with spaces/unicode', () => {
    expect(resolvePath(synth, 'faith_perspectives.Māori')!.parent[resolvePath(synth, 'faith_perspectives.Māori')!.key]).toBe('a perspective');
    expect(resolvePath(synth, 'faith_perspectives.Order of Calatrava')!.parent['Order of Calatrava']).toBe('another');
  });
  it('writes back through the resolved parent/key', () => {
    const pk = resolvePath(synth, 'jaw_drop_layers.0.content')!;
    pk.parent[pk.key] = 'edited';
    expect((synth.jaw_drop_layers as { content: string }[])[0].content).toBe('edited');
  });
  it('returns null for a missing path', () => {
    expect(resolvePath(synth, 'nope.0.x')).toBeNull();
  });
});

describe('acceptable — size guard against runaway rewrites', () => {
  const longField = 'x'.repeat(400); // >= 300 -> ratio band
  it('accepts a similar-length edit on a long field', () => {
    expect(acceptable(longField, 'y'.repeat(380))).toBe(true);
    expect(acceptable(longField, 'y'.repeat(600))).toBe(true);
  });
  it('rejects empty, truncated, or ballooned long-field output', () => {
    expect(acceptable(longField, null)).toBe(false);
    expect(acceptable(longField, '')).toBe(false);
    expect(acceptable(longField, 'y'.repeat(100))).toBe(false); // < 0.5x
    expect(acceptable(longField, 'y'.repeat(800))).toBe(false); // > 1.8x
  });

  const shortField = 'A short cultural perspective.'; // < 300 -> absolute delta
  it('allows a proportionally large but absolutely small change on a short field', () => {
    expect(acceptable(shortField, shortField + ' One corrected clause added here.')).toBe(true);
  });
  it('still rejects empty or a runaway balloon on a short field', () => {
    expect(acceptable(shortField, '')).toBe(false);
    expect(acceptable(shortField, 'y'.repeat(400))).toBe(false); // way over orig+240
  });
});
