/**
 * The flood map and timeline (24 Dec): every marker shown carries a date and
 * description checked against a readable source. Popol Vuh was dated 1500 BCE;
 * it was written down between 1554 and 1558 CE.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FLOOD_NARRATIVES, MIN_MAP_TRADITIONS, sourcedTraditions } from './flood';

describe('flood map data', () => {
  it('Popol Vuh is dated to when it was written down (1554-1558 CE)', () => {
    const pv = FLOOD_NARRATIVES.find((n) => n.id === 'popolv')!;
    expect(pv.year).toBeGreaterThanOrEqual(1554);
    expect(pv.year).toBeLessThanOrEqual(1558);
  });
  it('verified markers name a readable source', () => {
    const v = FLOOD_NARRATIVES.filter((n) => n.verified);
    expect(v.map((n) => n.id).sort()).toEqual(['meltwater', 'popolv', 'yellowriver']);
    for (const n of v) expect(n.verified!.url).toMatch(/^https:\/\//);
  });
  it('Nunn and Reid is cited as the 2016 Australian Geographer paper (47(1), January 2016 issue), as the source list gives it', () => {
    for (const n of FLOOD_NARRATIVES.filter((x) => /Nunn/.test(x.source) && x.region.includes('Australia'))) expect(n.source).toBe('Nunn & Reid, 2016');
  });
  it('no description claims more parallels than the report (bug: "12+ structural parallels")', () => {
    for (const n of FLOOD_NARRATIVES.filter((x) => x.verified)) expect(n.desc).not.toMatch(/\d+\+? structural (elements|parallels)/);
  });
});

// 25 Dec (Mike): the Great Flood map stays hidden until at least five sourced
// traditions are on it. Geological events are not traditions.
describe('flood map threshold', () => {
  it('counts traditions, not geological events or repeat markers of one tradition', () => {
    expect(sourcedTraditions(FLOOD_NARRATIVES.filter((n) => n.verified))).toBe(1); // Popol Vuh; Tahiti and Yellow River are geological
    expect(sourcedTraditions(FLOOD_NARRATIVES.filter((n) => ['genesis', 'quran', 'blacksea'].includes(n.id)))).toBe(1); // both tagged Israelite (Genesis)
  });
  it('needs five', () => {
    expect(MIN_MAP_TRADITIONS).toBe(5);
  });
  it('the page shows the flood map only at the threshold, and its contents entry follows the same rule', () => {
    const page = readFileSync(join(__dirname, '../../../app/topics/[slug]/page.tsx'), 'utf8');
    expect(page).toMatch(/showMap = mapEnabled && vizNarratives\.length > 0 && \(!FLOOD_SLUGS\.has\(slug\) \|\| sourcedTraditions\(vizNarratives\) >= MIN_MAP_TRADITIONS\)/);
    expect(page).toMatch(/\.\.\.\(showMap \? \[\{ id: 'geographic-spread'/);
    expect(page).toMatch(/\{showMap && \(/);
  });
});
