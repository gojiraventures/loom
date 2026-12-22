import { it, expect, vi, afterEach } from 'vitest';
import { receipt } from './buffer-receipt';
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
function stub(post: unknown, status = 200) {
  vi.stubEnv('BUFFER_ACCESS_TOKEN', 'mock');
  const fetch = vi.fn(async () => Response.json({ data: { post } }, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
const sent = { id: 'a', status: 'SENT', sentAt: '2026-01-01T10:00:00Z' };
it('reads an exact receipt without requesting a mutation', async () => {
  const fetch = stub(sent);
  expect(await receipt('a')).toEqual({ status: 'sent', sentAt: '2026-01-01T10:00:00.000Z' });
  expect(fetch).toHaveBeenCalledWith(
    'https://api.buffer.com/graphql',
    expect.objectContaining({ body: expect.stringContaining('query Receipt') }),
  );
});
it.each([
  null,
  { ...sent, id: 'b' },
  { ...sent, sentAt: null },
  { ...sent, sentAt: '2099-01-01' },
  { ...sent, sentAt: 'invalid' },
])('leaves uncertain delivery alone %j', async (p) => {
  stub(p);
  expect((await receipt('a')).status).toBe('unknown');
});
it.each([401, 403])('reports credential failure %i', async (status) => {
  stub(null, status);
  expect((await receipt('a')).status).toBe('credentials');
});
it('reports rate limiting', async () => {
  stub(null, 429);
  expect((await receipt('a')).status).toBe('unavailable');
});
it('recognizes GraphQL access denial even with HTTP 200', async () => {
  vi.stubEnv('BUFFER_ACCESS_TOKEN', 'mock');
  vi.stubGlobal('fetch', async () => Response.json({ errors: [{ extensions: { code: 'FORBIDDEN' } }] }));
  expect((await receipt('a')).status).toBe('credentials');
});
