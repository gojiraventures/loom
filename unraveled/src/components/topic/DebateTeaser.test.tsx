import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DebateTeaser } from './DebateTeaser';

// 25 Dec: with no written summary the short page cut the first two sentences out of
// the full case, which stopped mid-argument ("The first pillar is the evidentiary
// architecture itself.") and once mid-name ("…requires Washington D.").
describe('short-page debate teaser', () => {
  const full = 'The case rests on four pillars. The first pillar is the evidentiary architecture itself. More follows.';
  it('shows written summaries', () => {
    const html = renderToStaticMarkup(<DebateTeaser advocateCase={full} skepticCase={full} slug="x" advocateSummary="For, in full." skepticSummary="Against, in full." />);
    expect(html).toContain('For, in full.');
    expect(html).toContain('Against, in full.');
  });
  it('never cuts an excerpt out of the full case', () => {
    const html = renderToStaticMarkup(<DebateTeaser advocateCase={full} skepticCase={full} slug="x" />);
    expect(html).not.toContain('The first pillar');
    expect(html).toBe('');
  });
  it('shows nothing if only one side has a summary', () => {
    expect(renderToStaticMarkup(<DebateTeaser advocateCase={full} skepticCase={full} slug="x" advocateSummary="For." />)).toBe('');
  });
});
