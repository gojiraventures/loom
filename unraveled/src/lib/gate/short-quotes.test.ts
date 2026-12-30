/**
 * R108 2: a checker's answer may split a quote and leave a short piece ("Reid said."). Code can't confirm a
 * piece under 12 characters, so the whole answer failed although every word is in the source. A short piece
 * is now ignored when it is in the source and at least one quote of 12 characters or more is found.
 * An answer with only short quotes still fails, and so does any quote not in the source.
 */
import { describe, expect, it } from 'vitest';
import { checkSupport } from './checker';

const SRC = { n: 10, title: 'Ancient sea rise tale told accurately for 10,000 years' };
const TEXT = '"There are aspects of storytelling in Australia that involved kin-based responsibilities to tell the stories accurately," Reid said. That rigor may have kept the stories true.';
const CLAIM = [{ id: '1', claim: 'Reid says relatives had a duty to tell them correctly.', passages: [TEXT] }];
const said = (quotes: string[]) => async () => JSON.stringify({ identity: 'match', claims: [{ id: '1', verdict: 'supported', quotes, reason: 'stated' }] });
const verdict = async (quotes: string[]) => (await checkSupport(said(quotes), SRC, TEXT, CLAIM, TEXT)).claims[0].verdict;

describe('short quote pieces (R108 2)', () => {
  it('a long quote found, plus a short piece also in the source: supported (the Reid answer)', async () => {
    expect(await verdict(['There are aspects of storytelling in Australia that involved kin-based responsibilities to tell the stories accurately', 'Reid said.'])).toBe('supported');
  });
  it('the whole sentence as one quote: supported, as before', async () => {
    expect(await verdict(['"There are aspects of storytelling in Australia that involved kin-based responsibilities to tell the stories accurately," Reid said.'])).toBe('supported');
  });
  it('only short quotes, even if in the source: not confirmed', async () => {
    expect(await verdict(['Reid said.'])).toBe('unsure');
    expect(await verdict(['Reid said.', 'the stories'])).toBe('unsure');
  });
  it('a short piece that is not in the source still fails the answer', async () => {
    expect(await verdict(['There are aspects of storytelling in Australia that involved kin-based responsibilities', 'Nunn said.'])).toBe('unsure');
  });
  it('a long quote not in the source still fails the answer', async () => {
    expect(await verdict(['There are aspects of storytelling in Australia that involved kin-based responsibilities', 'Relatives had a sacred duty to keep every word.'])).toBe('unsure');
  });
});
