import { afterEach, expect, it, vi } from 'vitest';
import { loadCalendar } from './calendar';

afterEach(() => vi.unstubAllGlobals());

it('loads later pages and prefers confirmed delivery when a post changes status', async () => {
  const requests: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    const params = new URL(url, 'https://example.org').searchParams;
    const status = params.get('status');
    requests.push(params.get('platform') + ':' + status + ':' + params.get('offset'));
    const id = params.get('offset') === '1' ? 'second' : 'first';
    return Response.json({ total: status === 'published' ? 1 : 2,
      pieces: [{ id, status, scheduled_at: '2026-12-22T10:00:00Z' }] });
  });
  const result = await loadCalendar('x');
  expect(requests).toContain('x:scheduled:1');
  expect(result.map(p => p.status)).toEqual(['published', 'scheduled']);
});

it('does not report a partial or failed calendar as empty', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ pieces: [], total: 1 }));
  await expect(loadCalendar('all')).rejects.toThrow('Incomplete');
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }));
  await expect(loadCalendar('all')).rejects.toThrow('unavailable');
});
