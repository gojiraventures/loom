import { afterEach, expect, it, vi } from 'vitest';
import { loadDashboard } from './dashboard';
import { SIDEBAR_GROUPS } from './navigation';

afterEach(() => vi.unstubAllGlobals());

it('distinguishes empty queues from unavailable or malformed responses', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/sessions')) return Response.json({ sessions: [] });
    if (url.endsWith('/citations')) return Response.json({ total: 0 });
    if (url.includes('/replies')) return Response.json({ replies: [] }, { status: 503 });
    if (url.includes('/jobs')) return Response.json({ jobs: [{}] });
    if (url.includes('/pieces')) return Response.json({ pieces: [] });
    if (url.endsWith('/stats')) return Response.json({ people: {}, institutions: {}, dossiers: {} });
    throw new Error('Disconnected');
  });
  const data = await loadDashboard();
  expect(data.citationCount).toBe(0);
  expect(data.sessions).toEqual([]);
  expect(data.approvedPieces).toEqual([]);
  expect(data.replyCount).toBeUndefined();
  expect(data.awaitingSessionIds).toBeUndefined();
  expect(data.unavailable).toEqual(['Content health', 'Editorial', 'Replies', 'Research queue', 'Approvals']);
});

it('gives each shared admin item its own destination', () => {
  const links = SIDEBAR_GROUPS.flatMap(group => group.items.map(item => item.href));
  expect(new Set(links).size).toBe(links.length);
  expect(links.every(link => link?.startsWith('/admin') && link !== '/admin')).toBe(true);
  expect(links).toEqual(expect.arrayContaining(['/admin/health', '/admin?view=editorial',
    '/admin/distribution?view=replies', '/admin/distribution?view=performance']));
});

it('uses exact totals when the returned page is shorter than the queue', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/citations')) return Response.json({ items: [{}], total: 123 });
    if (url.includes('/replies')) return Response.json({ replies: [{}], total: 57 });
    return Response.json({}, { status: 503 });
  });
  const data = await loadDashboard();
  expect(data.citationCount).toBe(123);
  expect(data.replyCount).toBe(57);
});

it('retains available health and session data and excludes dismissed editorial flags', async () => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/stats')) return Response.json({
      people: {}, institutions: {}, dossiers: { total_published: 9, not_entity_scanned: 0 },
    });
    if (url.endsWith('/sessions')) return Response.json({
      sessions: [{ id: 's1', status: 'researching', topic: 'test', created_at: '2026-12-15' }],
    });
    if (url.endsWith('/list')) return Response.json([{
      id: 'a', title: 'test', editorial_review: {
        flags: ['dismissed', 'pending', 'resolved'].map(status => ({ severity: 'high', status })),
      },
    }]);
    return Response.json({}, { status: 503 });
  });
  const data = await loadDashboard();
  expect(data.health?.dossiers.total_published).toBe(9);
  expect(data.health?.people.needs_review).toBeNull();
  expect(data.unavailable).toContain('Content health');
  expect(data.unavailable).toContain('Approvals');
  expect(data.sessions?.[0].id).toBe('s1');
  expect(data.editorial?.[0].editorial_review?.flags).toEqual([{ severity: 'high', status: 'pending' }]);
});
