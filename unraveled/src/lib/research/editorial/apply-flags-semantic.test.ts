import { describe, expect, it } from 'vitest';
import { acceptable, resolvePath } from './apply-flags-semantic';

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
  const orig = 'x'.repeat(200);
  it('accepts a similar-length edit', () => {
    expect(acceptable(orig, 'y'.repeat(190))).toBe(true);
    expect(acceptable(orig, 'y'.repeat(300))).toBe(true);
  });
  it('rejects empty, truncated, or ballooned output', () => {
    expect(acceptable(orig, null)).toBe(false);
    expect(acceptable(orig, '')).toBe(false);
    expect(acceptable(orig, 'y'.repeat(50))).toBe(false);   // < 0.5x
    expect(acceptable(orig, 'y'.repeat(400))).toBe(false);  // > 1.8x
  });
});
