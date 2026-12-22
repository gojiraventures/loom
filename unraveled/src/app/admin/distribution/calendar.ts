import type { ScheduledPiece } from '../SocialCalendar';

export async function loadCalendar(platform: string) {
  const batches = await Promise.all(['scheduled', 'published'].map(async status => {
    const rows: ScheduledPiece[] = [];
    const params = new URLSearchParams({ status, calendar: '1' });
    if (platform !== 'all') params.set('platform', platform);
    for (;;) {
      params.set('offset', String(rows.length));
      const response = await fetch('/api/admin/social/pieces?' + params);
      if (!response.ok) throw Error('Calendar unavailable');
      const { pieces, total } = await response.json();
      if (!Array.isArray(pieces) || !Number.isSafeInteger(total) || total < 0 ||
          pieces.some(p => !p.id || !Number.isFinite(Date.parse(p.scheduled_at)))) {
        throw Error('Invalid calendar data');
      }
      rows.push(...pieces);
      if (rows.length >= total) return rows;
      if (!pieces.length) throw Error('Incomplete calendar');
    }
  }));
  // A scheduled post can become published between the two requests.
  return [...new Map(batches.flat().map(p => [p.id, p])).values()];
}
