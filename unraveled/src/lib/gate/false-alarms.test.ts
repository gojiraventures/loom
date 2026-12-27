import { describe, expect, it } from 'vitest';
import { checkSupport } from './checker';
import { cleanSourceText, isLandingPage, keyPassages } from './passages';

// Mike, 27 Dec: fixes for the checker's false alarms that must not let a real error through.
const SRC = { n: 1, title: 'A source' };
const TEXT = 'The bridge opened in 1932 after four years of work. The river is wide and slow.';
const one = (claim: string) => [{ id: '1', claim, passages: [TEXT] }];
const reply = (c: Record<string, unknown>) => async () => JSON.stringify({ identity: 'match', claims: [{ id: '1', ...c }] });

describe('"contradicted" needs the conflicting words; otherwise it is "does not cover", never a pass', () => {
  it('a contradiction quoted from the source is a contradiction', async () => {
    const r = await checkSupport(reply({ verdict: 'contradicted', quotes: ['The bridge opened in 1932'], reason: 'source says 1932' }), SRC, TEXT, one('The bridge opened in 1952.'), TEXT);
    expect(r.claims[0].verdict).toBe('contradicted');
  });
  it('a "contradiction" with no real quote becomes "does not cover", which still blocks', async () => {
    const r = await checkSupport(reply({ verdict: 'contradicted', quotes: ['words that are not in the source'], reason: 'x' }), SRC, TEXT, one('The bridge opened in 1952.'), TEXT);
    expect(r.claims[0].verdict).toBe('not_supported');
  });
  it('"does not cover" stays a block', async () => {
    const r = await checkSupport(reply({ verdict: 'not_supported', reason: 'not in the source' }), SRC, TEXT, one('The bridge cost $2 million.'), TEXT);
    expect(r.claims[0].verdict).toBe('not_supported');
  });
});

describe('long sources: passages found by the claim\'s names and numbers, with page code removed', () => {
  const filler = 'Unrelated paragraph about something else entirely. '.repeat(400);
  const long = `${filler} And he stayed yet other seven days; and again he sent forth the dove out of the ark. ${filler}`;
  it('finds the passage holding the claim\'s distinctive words', () => {
    expect(keyPassages(long, 'Noah sent out a dove from the ark after seven days.').join(' ')).toMatch(/sent forth the dove out of the ark/);
  });
  it('removes markup so it is not read as page text', () => {
    expect(cleanSourceText('Before <span class="geo">41.88</span> after &#xfeff; {"wt":"x"} end')).toBe('Before 41.88 after end');
  });
});

describe('a landing or catalogue page is not the work', () => {
  it('recognises Internet Archive item pages, book shops and bare home pages', () => {
    expect(isLandingPage('https://archive.org/details/chineseclassics02legg', 'Free Download, Borrow, and Streaming : Internet Archive')).toBe(true);
    expect(isLandingPage('https://encyclopedie.uchicago.edu/', 'The ARTFL Encyclopédie home')).toBe(true);
    expect(isLandingPage('https://en.wikipedia.org/wiki/Shroud_of_Turin', 'The Shroud of Turin is a length of linen cloth...')).toBe(false);
    expect(isLandingPage('https://www.nature.com/articles/nature05357', 'Decoding the ancient Greek astronomical calculator...')).toBe(false);
  });
});
