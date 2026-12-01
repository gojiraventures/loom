import { describe, it, expect } from 'vitest';
import { stripTypographicDashes, sanitizeDashesDeep } from './text-sanitize';

describe('stripTypographicDashes', () => {
  it('replaces a spaced em dash with a comma', () => {
    expect(stripTypographicDashes('The claim — widely repeated — is false.'))
      .toBe('The claim, widely repeated, is false.');
  });

  it('replaces an unspaced em dash with a comma', () => {
    expect(stripTypographicDashes('word—word')).toBe('word, word');
  });

  it('converts a numeric en dash range to "X to Y"', () => {
    expect(stripTypographicDashes('7,000–10,000 years ago')).toBe('7,000 to 10,000 years ago');
  });

  it('replaces any remaining en dash with a hyphen', () => {
    expect(stripTypographicDashes('pages 12–15 non-numeric–case')).toBe('pages 12 to 15 non-numeric-case');
  });

  it('leaves normal hyphens and text untouched', () => {
    const s = 'A well-known, ordinary sentence with no special punctuation.';
    expect(stripTypographicDashes(s)).toBe(s);
  });
});

describe('sanitizeDashesDeep', () => {
  it('strips dashes from every nested string field', () => {
    const input = {
      title: 'A — Title',
      layers: [{ content: 'X—Y', range: '100–200' }],
      keep: 42,
    };
    const out = sanitizeDashesDeep(input);
    expect(out.title).toBe('A, Title');
    expect(out.layers[0].content).toBe('X, Y');
    expect(out.layers[0].range).toBe('100 to 200');
    expect(out.keep).toBe(42);
  });
});

import { stripPipelineArtifacts, sanitizeProseDeep } from './text-sanitize';

describe('stripPipelineArtifacts', () => {
  it('removes parenthetical finding ids with confidence', () => {
    expect(stripPipelineArtifacts('The seal was broken (finding 654a5b2c, confidence 0.95).'))
      .toBe('The seal was broken.');
  });
  it('removes uuid lists', () => {
    expect(stripPipelineArtifacts('It predicts eclipses (67f9459c-225c-4070-8c7b-b81cc157c37c, faa4319c-225c-4070-8c7b-b81cc157c37d).'))
      .toBe('It predicts eclipses.');
  });
  it('removes bare finding references and confidence parentheticals', () => {
    expect(stripPipelineArtifacts('Dates hold (confidence: 0.91), as noted in finding 9dc87e0c.'))
      .toBe('Dates hold.');
  });
  it('leaves ordinary prose and hex-like words alone', () => {
    const s = 'The finding of 1923 at decade-old sites, and confidence in it, stands.';
    expect(stripPipelineArtifacts(s)).toBe(s);
  });
});

describe('sanitizeProseDeep', () => {
  it('cleans nested prose but not id or url fields', () => {
    const out = sanitizeProseDeep({ id: 'abc12345', url: 'https://x.org/a—b', items: [{ finding: 'A — B (finding deadbeef).' }] });
    expect(out).toEqual({ id: 'abc12345', url: 'https://x.org/a—b', items: [{ finding: 'A, B.' }] });
  });
});
