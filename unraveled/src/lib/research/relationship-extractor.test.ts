import { expect, it } from 'vitest';
import {
  normalize,
  resolveType,
  PERSON_PERSON,
  PERSON_INSTITUTION,
  INSTITUTION_INSTITUTION,
} from './relationship-extractor';

it('normalizes free-text types to snake_case tokens', () => {
  expect(normalize('Collaborated With')).toBe('collaborated_with');
  expect(normalize('employed-by')).toBe('employed_by');
  expect(normalize('  MEMBER  ')).toBe('member');
});

it('accepts exact vocabulary tokens', () => {
  expect(resolveType('mentor', PERSON_PERSON)).toBe('mentor');
  expect(resolveType('funded_by', PERSON_INSTITUTION)).toBe('funded_by');
  expect(resolveType('merged_into', INSTITUTION_INSTITUTION)).toBe('merged_into');
});

it('maps the natural-language phrasings the backfill actually failed on', () => {
  // These are the exact phrasings that got rejected in the first backfill run.
  expect(resolveType('collaborated with', PERSON_PERSON)).toBe('collaborator');
  expect(resolveType('employed by', PERSON_INSTITUTION)).toBe('employed');
  expect(resolveType('mentored', PERSON_PERSON)).toBe('mentor');
  expect(resolveType('opposed', PERSON_PERSON)).toBe('criticized');
  expect(resolveType('member of', PERSON_INSTITUTION)).toBe('member');
  expect(resolveType('founded', PERSON_INSTITUTION)).toBe('founded');
});

it('strips trailing prepositions to reach a valid token', () => {
  expect(resolveType('investigated by', PERSON_INSTITUTION)).toBe('investigated_by');
  expect(resolveType('funded by', PERSON_PERSON)).toBe('funded');
});

it('returns null for a type with no mapping into the pair vocabulary', () => {
  expect(resolveType('time traveled with', PERSON_PERSON)).toBeNull();
  // "parent" is institution-only; it must not sneak into a person-person edge
  expect(resolveType('parent', PERSON_PERSON)).toBeNull();
});
