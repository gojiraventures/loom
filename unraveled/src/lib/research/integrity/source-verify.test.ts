import { describe, expect, it } from 'vitest';
import { extractTitle, textSnippet, parseMatch } from './source-verify';

describe('extractTitle', () => {
  it('prefers og:title over <title>', () => {
    expect(extractTitle('<meta property="og:title" content="Genesis (Genesis album)"><title>other</title>'))
      .toBe('Genesis (Genesis album)');
  });
  it('falls back to <title>', () => {
    expect(extractTitle('<head><title>Book of Genesis - Wikipedia</title></head>')).toBe('Book of Genesis - Wikipedia');
  });
  it('decodes entities and collapses whitespace', () => {
    expect(extractTitle('<title>A &amp;  B\n  C</title>')).toBe('A & B C');
  });
  it('returns null when there is no title', () => {
    expect(extractTitle('<h1>no title here</h1>')).toBeNull();
  });
});

describe('textSnippet', () => {
  it('strips script/style/tags and collapses whitespace', () => {
    const html = '<style>.x{color:red}</style><p>Hello</p><script>var x=1;</script><p>world</p>';
    expect(textSnippet(html)).toBe('Hello world');
  });
  it('truncates to the max length', () => {
    expect(textSnippet('<p>' + 'a'.repeat(1000) + '</p>', 50)).toHaveLength(50);
  });
});

describe('parseMatch — never silently "match" on junk', () => {
  it('reads a clean verdict', () => {
    expect(parseMatch('{"verdict":"mismatch","reason":"album, not scripture"}')).toBe('mismatch');
    expect(parseMatch('{"verdict":"match"}')).toBe('match');
  });
  it('extracts JSON embedded in prose', () => {
    expect(parseMatch('Answer: {"verdict":"match"} done')).toBe('match');
  });
  it('defaults to uncertain on junk, empty, or an invalid verdict', () => {
    expect(parseMatch('not json')).toBe('uncertain');
    expect(parseMatch('')).toBe('uncertain');
    expect(parseMatch('{"verdict":"maybe"}')).toBe('uncertain');
  });
});
