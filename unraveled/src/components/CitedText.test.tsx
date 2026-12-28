import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { CitedText } from './CitedText';

describe('source numbers for every reader (Mike, 28 Dec)', () => {
  it('a number is a small link to the source list, with no sign-in check', () => {
    const html = renderToStaticMarkup(createElement(CitedText, { text: 'A fact.[3] Two.[4, 5]' }));
    expect(html).toContain('href="#source-3"');
    expect(html).toContain('href="#source-4"');
    expect(html).toContain('href="#source-5"');
    expect(html).not.toMatch(/\[\d/);
    expect(readFileSync('src/components/CitedText.tsx', 'utf8')).not.toMatch(/useRole|isPaid/);
  });
  it('text without numbers is unchanged', () => {
    expect(renderToStaticMarkup(createElement(CitedText, { text: 'Plain text, no numbers.' }))).toBe('Plain text, no numbers.');
  });
  it('the culture cards link their numbers too (short and full view)', () => {
    expect(readFileSync('src/components/topic/TraditionSamples.tsx', 'utf8')).toMatch(/<MaybeCited text=\{description\} \/>/);
    expect(readFileSync('src/app/topics/[slug]/page.tsx', 'utf8')).toMatch(/leading-\[1\.75\]"><MaybeCited text=\{description\} \/>/);
  });
  it('the source list is open to everyone: the gate around its later entries renders its content', () => {
    expect(readFileSync('src/components/ContentGate.tsx', 'utf8')).toMatch(/return <>\{children\}<\/>/);
  });
});

describe('a number with no source is never shown (R57)', () => {
  it('numbers past the end of the source list are left out of every reader text; good ones stay', async () => {
    const { dropDanglingCitations } = await import('@/lib/gate/hides');
    const { clean } = await import('@/lib/gate/test-report');
    const r = clean();
    const n = r.synthesized_output.sources.length;
    r.synthesized_output.executive_summary = `Good.[1] Bad.[${n + 9}] Mixed.[1, ${n + 9}]`;
    r.selected_components = [{ id: 'debate_simulator', enabled: true, data: { advocate: { paragraphs: [`Claim.[${n + 2}]`] } } }];
    const { report, dropped } = dropDanglingCitations(r);
    expect(report.synthesized_output.executive_summary).toBe('Good.[1] Bad. Mixed.[1]');
    expect(JSON.stringify(report.selected_components)).not.toContain(`[${n + 2}]`);
    expect(dropped).toEqual(expect.arrayContaining([n + 9, n + 2]));
    expect(report.synthesized_output.sources).toEqual(r.synthesized_output.sources);
  });
  it('a report whose numbers all point to sources is returned unchanged', async () => {
    const { dropDanglingCitations } = await import('@/lib/gate/hides');
    const { clean } = await import('@/lib/gate/test-report');
    const r = clean();
    expect(dropDanglingCitations(r)).toEqual({ report: r, dropped: [] });
  });
  it('the page applies it to what readers see', () => {
    expect(readFileSync('src/app/topics/[slug]/page.tsx', 'utf8')).toMatch(/dropDanglingCitations\(/);
  });
});

describe('R58 fixes', () => {
  it('neighbouring numbers get a small comma between them, for [1, 2] and for [1][2]', () => {
    for (const t of ['A.[1, 2]', 'A.[1][2]']) {
      const html = renderToStaticMarkup(createElement(CitedText, { text: t }));
      expect(html.match(/href="#source-/g)).toHaveLength(2);
      expect(html).toMatch(/source-1"[^>]*>1<\/a><\/sup><sup[^>]*>,<\/sup><sup[^>]*><a href="#source-2"/);
    }
    expect(renderToStaticMarkup(createElement(CitedText, { text: 'A.[1] B.[2]' }))).not.toMatch(/>,<\/sup>/);
  });
  it('text without numbers is tidied exactly as before (double spaces, space before punctuation)', () => {
    expect(renderToStaticMarkup(createElement(CitedText, { text: 'Britain.  At the time , low.' }))).toBe('Britain. At the time, low.');
  });
  it('the debate simulator and the Where-it-stands list link their numbers too', () => {
    expect(readFileSync('src/components/interactive/DebateSimulator.tsx', 'utf8')).toMatch(/<MaybeCited text=\{expanded \|\| !isLong \? text : firstSentence \+ '…'\} \/>/);
    expect(readFileSync('src/app/topics/[slug]/page.tsx', 'utf8')).toMatch(/<span><MaybeCited text=\{it\} \/><\/span>/);
  });
  it('the short view shows the source list when its culture cards cite', () => {
    expect(readFileSync('src/app/topics/[slug]/page.tsx', 'utf8')).toMatch(/traditionSamples\.some\(\(\[, d\]\) => hasCitationMarkers\(d\)\)/);
  });
  it('a finding with no short explanation shows its first two sentences; if they cite, the short view lists sources', async () => {
    const { shownExplanations } = await import('@/components/topic/TopFindings');
    const layers = [{ level: 1, title: 'T', content: 'One.[8] Two. Three.', evidence_hook: '' }] as never;
    expect(shownExplanations(layers, undefined)[0]).toMatch(/\[8\]/);
    expect(readFileSync('src/app/topics/[slug]/page.tsx', 'utf8')).toMatch(/shownExplanations\(output\.jaw_drop_layers, overviewFindings, overviewFindingCount\(shown\)\)/);
  });
  it('a page with a link to a source that is not listed is caught', async () => {
    const { danglingSourceLinks } = await import('@/lib/gate/page-anchors');
    expect(danglingSourceLinks('<a href="#source-2">2</a><div id="source-1"></div>')).toEqual([2]);
    expect(danglingSourceLinks('<a href="#source-1">1</a><div id="source-1"></div>')).toEqual([]);
  });
});
