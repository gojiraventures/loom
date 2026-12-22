import { expect, it } from 'vitest';
import { duplicatePairs, type Profile } from './model';
const profile = (id: string, name: string, kind: Profile['kind'] = 'person', status = 'draft'): Profile => ({
  id,
  name,
  kind,
  status,
  short_bio: null,
  slug: null,
});
it('compares accents and middle names in stable order', () => {
  const a = profile('a', 'Zoë T. Bell'),
    b = profile('b', 'Zoe Bell');
  expect(duplicatePairs([b, a])).toEqual([{ left: a, right: b, reason: 'Same first and last name' }]);
});
it('excludes archived profiles and separates organizations from people', () => {
  expect(
    duplicatePairs([
      profile('a', 'Lee Lee'),
      profile('b', 'Lee Lee', 'institution'),
      profile('c', 'Lee Lee', 'person', 'archived'),
    ]),
  ).toHaveLength(0);
});
it('finds every unique organization pair', () => {
  expect(
    duplicatePairs(
      ['The North', 'North LLC', 'North Inc.'].map((name, i) => profile(String(i), name, 'institution')),
    ),
  ).toHaveLength(3);
});
