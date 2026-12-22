import { afterEach, beforeEach, expect, it } from 'vitest';
import { checkMuseAuth } from './auth';

const ORIGINAL = process.env.MUSE_API_SECRET;
afterEach(() => { process.env.MUSE_API_SECRET = ORIGINAL; });

function req(auth?: string): Request {
  return new Request('https://x/api/muse/health', auth ? { headers: { authorization: auth } } : undefined);
}

it('503 when the secret env var is not configured', () => {
  delete process.env.MUSE_API_SECRET;
  expect(checkMuseAuth(req('Bearer anything'))).toEqual({ ok: false, status: 503 });
});

it('401 when the bearer is missing', () => {
  process.env.MUSE_API_SECRET = 'sekret-value-123';
  expect(checkMuseAuth(req())).toEqual({ ok: false, status: 401 });
});

it('401 when the bearer is wrong (incl. different length)', () => {
  process.env.MUSE_API_SECRET = 'sekret-value-123';
  expect(checkMuseAuth(req('Bearer wrong')).ok).toBe(false);
  expect(checkMuseAuth(req('Bearer sekret-value-124')).ok).toBe(false);
});

it('passes on the exact bearer (case-insensitive scheme)', () => {
  process.env.MUSE_API_SECRET = 'sekret-value-123';
  expect(checkMuseAuth(req('Bearer sekret-value-123'))).toEqual({ ok: true });
  expect(checkMuseAuth(req('bearer sekret-value-123'))).toEqual({ ok: true });
});
