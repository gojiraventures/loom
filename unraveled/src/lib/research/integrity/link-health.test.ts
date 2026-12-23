import { describe, expect, it } from 'vitest';
import { classifyStatus, extractUrls } from './link-health';

describe('classifyStatus — only true 404/410 count as dead', () => {
  it('treats 2xx/3xx as ok', () => {
    for (const c of [200, 201, 202, 203, 301, 302, 303, 304, 308]) expect(classifyStatus(c)).toBe('ok');
  });
  it('treats 404/410 as dead', () => {
    expect(classifyStatus(404)).toBe('dead');
    expect(classifyStatus(410)).toBe('dead');
  });
  it('treats anti-bot codes as blocked (NOT dead) — scholarly hosts do this', () => {
    for (const c of [401, 403, 405, 406, 429]) expect(classifyStatus(c)).toBe('blocked');
  });
  it('treats network failure (0) and 5xx as unknown, never dead', () => {
    expect(classifyStatus(0)).toBe('unknown');   // OpenLibrary/ETCSL refusing the sandbox
    expect(classifyStatus(500)).toBe('unknown');  // Cambridge bot-protection
    expect(classifyStatus(503)).toBe('unknown');
    expect(classifyStatus(504)).toBe('unknown');
  });
});

describe('extractUrls', () => {
  it('pulls distinct urls and strips trailing punctuation/wrappers', () => {
    const text = 'see https://doi.org/10.1/x, and "https://en.wikipedia.org/wiki/Enoch" and https://doi.org/10.1/x again.';
    const urls = extractUrls(text);
    expect(urls).toContain('https://doi.org/10.1/x');
    expect(urls).toContain('https://en.wikipedia.org/wiki/Enoch');
    expect(urls.filter((u) => u === 'https://doi.org/10.1/x')).toHaveLength(1); // distinct
    expect(urls.some((u) => u.endsWith(','))).toBe(false);
  });
});
