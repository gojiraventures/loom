import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageProblems } from './page-health';

const p = (t: string) => `<p>${t}</p>`;
describe('page health', () => {
  it('passes a heading followed by subheadings with text', () => {
    expect(pageProblems(`<section id="e"><h2>The Evidence</h2><div><h3>One</h3>${p('Some real finding text here.')}</div></section>`)).toEqual([]);
  });
  it('flags a heading with nothing under it before the next same-level heading', () => {
    expect(pageProblems(`<section id="a"><h2>Empty</h2><h2>Full</h2>${p('Plenty of words under this one.')}</section>`)).toEqual(['heading with nothing under it: "Empty"']);
  });
  it('flags a heading whose subheadings are themselves empty', () => {
    expect(pageProblems(`<section id="a"><h2>Top</h2><h3>Sub</h3></section>${p('later text outside the section')}`).join('|')).toMatch(/nothing under it: "Top".*nothing under it: "Sub"/);
  });
  it('flags a section with only its heading', () => {
    expect(pageProblems(`<section id="q"><h2>Open Questions</h2></section>`)).toContain('empty section #q: "Open Questions"');
  });
  it('accepts an audio player as content', () => {
    expect(pageProblems(`<section><span>Listen</span><h3>Audio Overview</h3><audio src="a.mp3"></audio></section>`)).toEqual([]);
  });
  it('flags error and placeholder text', () => {
    expect(pageProblems(p('Application error: a client-side exception has occurred'))[0]).toMatch(/Application error/);
    expect(pageProblems(p('Score: NaN out of 100 for this one'))[0]).toMatch(/NaN/);
  });
  it('flags a rating widget (removed from every report, 25 Dec)', () => {
    expect(pageProblems(`<div aria-label="Article rating"><button aria-label="Rate 1 star">☆</button></div><span>No ratings yet</span>`)).toContain('rating widget on the page');
  });
});

describe('report page template', () => {
  it('renders no star rating', () => {
    const page = readFileSync(join(__dirname, '../../app/topics/[slug]/page.tsx'), 'utf8');
    expect(page).not.toMatch(/StarRating/);
  });
});
