/**
 * The flood map and timeline (24 Dec): every marker shown carries a date and
 * description checked against a readable source. Popol Vuh was dated 1500 BCE;
 * it was written down between 1554 and 1558 CE.
 */
import { describe, expect, it } from 'vitest';
import { FLOOD_NARRATIVES } from './flood';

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
  it('no description claims more parallels than the report (bug: "12+ structural parallels")', () => {
    for (const n of FLOOD_NARRATIVES.filter((x) => x.verified)) expect(n.desc).not.toMatch(/\d+\+? structural (elements|parallels)/);
  });
});
