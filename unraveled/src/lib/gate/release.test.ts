import { describe, expect, it } from 'vitest';
import { splitUnread } from './release';

describe('a claim whose source could not be read goes to Mike, not to "blocked"', () => {
  const sources = [{ title: 'Diocese', author: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Diocese' }, { title: 'Krautheimer', url: null }];
  it('becomes a sign-off with the source named and linked', () => {
    const r = splitUnread([{ check: 'check_could_not_run', path: 'advocate_case', where: 'Case for', excerpt: 'A bishop\'s diocese usually followed a city.', reason: 'source [1] could not be read: HTTP 403' }], sources);
    expect(r.issues).toEqual([]);
    expect(r.unread).toEqual([{ key: expect.any(String), claim: 'A bishop\'s diocese usually followed a city.', source: 'Diocese, Wikipedia', url: 'https://en.wikipedia.org/wiki/Diocese', passage: null }]);
  });
  it('stays a blocker when a checker call failed, or one cited source was read and failed', () => {
    const r = splitUnread([
      { check: 'check_could_not_run', path: 'x', where: 'x', reason: 'checking source [1] failed: timeout' },
      { check: 'check_could_not_run', path: 'y', where: 'y', reason: 'source [2] could not be read: no link; source [1]: unsure' },
      { check: 'unsupported_claim', path: 'z', where: 'z', reason: 'Source [1]: says 1860s' },
    ], sources);
    expect(r.unread).toEqual([]);
    expect(r.issues.map((i) => i.path)).toEqual(['x', 'y', 'z']);
  });
});
