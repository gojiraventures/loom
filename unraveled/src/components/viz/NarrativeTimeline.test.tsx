import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FLOOD_NARRATIVES } from '@/lib/viz/topics/flood';
import { NarrativeTimeline } from './NarrativeTimeline';

// 24 Dec: the Great Flood timeline showed an empty strip. With only a few dated
// traditions they sit at the two ends of the scale, and the view opened scrolled
// to the middle, so every marker was off-screen.
function visibleMarkers(html: string) {
  const [vx, , vw] = /viewBox="([^"]+)"/.exec(html)![1].split(' ').map(Number);
  const xs = [...html.matchAll(/<circle cx="([\d.]+)"/g)].map((m) => Number(m[1]));
  return { xs, shown: xs.filter((x) => x >= vx && x <= vx + vw) };
}

describe('narrative timeline', () => {
  it('with the source-checked flood markers, every marker is in view and there is nothing to scroll', () => {
    const html = renderToStaticMarkup(<NarrativeTimeline narratives={FLOOD_NARRATIVES.filter((n) => n.verified)} />);
    const { xs, shown } = visibleMarkers(html);
    expect(xs.length).toBeGreaterThan(0);
    expect(shown).toEqual(xs);
    expect(html).not.toContain('type="range"');
  });

  it('with many markers it still offers the scroll bar', () => {
    const html = renderToStaticMarkup(<NarrativeTimeline narratives={FLOOD_NARRATIVES} />);
    expect(html).toContain('type="range"');
  });
  it('the page hides the timeline when fewer than two traditions are dated (one point says nothing)', () => {
    const page = readFileSync(join(__dirname, '../../app/topics/[slug]/page.tsx'), 'utf8');
    expect(page).toMatch(/showTimeline = timelineEnabled && timelineDates >= 2/);
    expect(page).toMatch(/\{showTimeline && \(/);
    expect(FLOOD_NARRATIVES.filter((n) => n.verified && n.type !== 'geological')).toHaveLength(1);
  });
});
