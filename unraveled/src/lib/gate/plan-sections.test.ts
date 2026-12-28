import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { applyEdits, textAt, type Edit } from './hides';
import { readerFields } from './fields';
import { codeChecks } from './code-checks';
import { clean } from './test-report';
import { parseBlocks } from '@/components/topic/AddedSection';
import { AddedSection } from '@/components/topic/AddedSection';
import { hasCitationMarkers } from '@/lib/citation-markers';

const src = (key: string, url: string) => ({ kind: 'add_source', key, source: { title: `Source ${key}`, author: 'A', year: 2020, source_type: 'journal', url, credibility_tier: 1 } }) as Edit;

describe('plan sections (Mike, 28 Dec): one general way to add a titled section with its own sources', () => {
  it('adds a section placed before the debate, with its sources numbered after the existing ones', () => {
    const r = clean();
    const n0 = r.synthesized_output.sources.length;
    const out = applyEdits(r, [
      src('usgs', 'https://example.org/usgs'),
      { kind: 'add_section', id: 'whole-world', title: 'Was the Whole World Flooded?', place: 'before_debate', text: 'The plates collided.[@usgs] The sea rose.[@usgs]' },
    ]);
    expect(out.added_sections).toEqual([{ id: 'whole-world', title: 'Was the Whole World Flooded?', place: 'before_debate', text: `The plates collided.[${n0 + 1}] The sea rose.[${n0 + 1}]` }]);
    expect(out.synthesized_output.sources).toHaveLength(n0 + 1);
  });

  it('a section can also sit just after the debate', () => {
    const out = applyEdits(clean(), [{ kind: 'add_section', id: 'c', title: 'How Different Cultures Tell It', place: 'after_debate', text: 'Not seven versions of Noah.[1]' }]);
    expect(out.added_sections![0].place).toBe('after_debate');
  });

  it('the page shows each section at its place in both views', () => {
    const page = require('node:fs').readFileSync('src/app/topics/[slug]/page.tsx', 'utf8') as string;
    expect(page.match(/x\.place === 'before_debate'\)\.map\(\(x\) => <AddedSection/g)).toHaveLength(2);
    expect(page.match(/x\.place === 'after_debate'\)\.map\(\(x\) => <AddedSection/g)).toHaveLength(2);
  });

  it('the same kind of edit adds a finding at the place the plan says, with its short-view explanation', () => {
    const r = clean();
    r.overview_findings = r.synthesized_output.jaw_drop_layers.map((_, i) => `Explanation ${i + 1}.[1]`);
    const out = applyEdits(r, [
      src('usgs', 'https://example.org/usgs'),
      { kind: 'add_section', id: 'vancouver', as: 'finding', index: 1, title: 'Vancouver Island: a story with a date on it', text: 'The sea came in at night.[@usgs]', short: 'One survived.[@usgs]' },
    ]);
    const n = r.synthesized_output.sources.length + 1;
    expect(out.synthesized_output.jaw_drop_layers[1]).toMatchObject({ title: 'Vancouver Island: a story with a date on it', content: `The sea came in at night.[${n}]` });
    expect(out.synthesized_output.jaw_drop_layers).toHaveLength(r.synthesized_output.jaw_drop_layers.length + 1);
    expect(out.overview_findings![1]).toBe(`One survived.[${n}]`);
    expect(out.overview_findings![0]).toBe('Explanation 1.[1]');
    expect(out.added_sections ?? []).toEqual([]);
  });

  it('a source already listed (same link) is reused, not added twice', () => {
    const r = clean();
    const url = r.synthesized_output.sources[1].url!;
    const out = applyEdits(r, [src('marks', url), { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@marks]' }]);
    expect(out.synthesized_output.sources).toHaveLength(r.synthesized_output.sources.length);
    expect(out.added_sections![0].text).toBe('A fact.[2]');
  });

  it('source keys work in any edited text, not only in sections', () => {
    const r = clean();
    r.origin_context = 'Old context.';
    const out = applyEdits(r, [src('k', 'https://example.org/k'), { kind: 'text', path: '@origin_context', from: 'Old context.', to: 'New context.[@k]' }]);
    expect(out.origin_context).toBe(`New context.[${r.synthesized_output.sources.length + 1}]`);
  });

  it('an added section with no sources is refused', () => {
    expect(() => applyEdits(clean(), [{ kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'An unsourced claim.' }])).toThrow(/no source/);
    expect(() => applyEdits(clean(), [{ kind: 'add_section', id: 'f', as: 'finding', index: 0, title: 'T', text: 'An unsourced claim.' }])).toThrow(/no source/);
  });

  it('an unknown source key is refused', () => {
    expect(() => applyEdits(clean(), [{ kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@nope]' }])).toThrow(/unknown source key "nope"/);
  });

  it('two sections with the same id are refused', () => {
    const e: Edit = { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[1]' };
    expect(() => applyEdits(clean(), [e, e])).toThrow(/already/);
  });

  it('the stored report is never changed', () => {
    const r = clean();
    const before = JSON.stringify(r);
    applyEdits(r, [src('k', 'https://example.org/k'), { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@k]' }]);
    expect(JSON.stringify(r)).toBe(before);
  });
});

describe('plan sections: the gate checks them as strictly as existing text', () => {
  const withSection = () => applyEdits(clean(), [src('k', 'https://example.org/k'), { kind: 'add_section', id: 'w', title: 'Was the Whole World Flooded?', place: 'before_debate', text: 'The plates collided.[@k]' }]);
  it('added sections are reader fields (heading and body), so every check runs on them', () => {
    const f = readerFields(withSection());
    expect(f.find((x) => x.path === '@added_sections.0.title')).toMatchObject({ role: 'heading', text: 'Was the Whole World Flooded?' });
    expect(f.find((x) => x.path === '@added_sections.0.text')).toMatchObject({ role: 'body' });
  });
  it('their text can be addressed by hides and text edits like any field', () => {
    const r = withSection();
    expect(textAt(r, '@added_sections.0.text')).toMatch(/^The plates collided/);
    const out = applyEdits(r, [{ kind: 'text', path: '@added_sections.0.text', from: 'The plates collided.', to: 'The plates met.' }]);
    expect(out.added_sections![0].text).toMatch(/^The plates met\./);
  });
  it('a section that somehow has no citation is a gate blocker', () => {
    const r = clean();
    r.added_sections = [{ id: 'x', title: 'T', place: 'before_debate', text: 'An unsourced claim.' }];
    expect(codeChecks(r).blockers.some((b) => b.check === 'missing_citation' && b.path === '@added_sections.0.text')).toBe(true);
  });
  it('a citation number past the end of the source list is caught', () => {
    const r = clean();
    r.added_sections = [{ id: 'x', title: 'T', place: 'before_debate', text: 'A fact.[99]' }];
    expect(codeChecks(r).blockers.some((b) => b.path === '@added_sections.0.text')).toBe(true);
  });
  it('a report with no added sections has exactly the same fields as before', () => {
    const r = clean();
    expect(readerFields(r).some((f) => f.path.startsWith('@added_sections'))).toBe(false);
  });
});

describe('plan sections: rendering', () => {
  it('a small table inside a section', () => {
    const blocks = parseBlocks('Intro line.[1]\n\n| Tradition | Kind |\n|---|---|\n| Babylonian | The gods decide |\n| Chinese | Rivers break out |\n\nAfter.');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'table', 'p']);
    expect(blocks[1]).toEqual({ type: 'table', head: ['Tradition', 'Kind'], rows: [['Babylonian', 'The gods decide'], ['Chinese', 'Rivers break out']] });
  });
  it('lists and paragraphs', () => {
    expect(parseBlocks('Lead:\n- one\n- two').map((b) => b.type)).toEqual(['list']);
  });
  it('text in a plan never runs as code: tags and script render as plain text', () => {
    const html = renderToStaticMarkup(createElement(AddedSection, { section: { id: 'x', title: '<img src=x onerror=alert(1)>', place: 'before_debate', text: '<script>alert(1)</script> A fact.[1]\n\n| a | <b>b</b> |\n|---|---|\n| <i>c</i> | d |' } }));
    expect(html).not.toMatch(/<script|<img|<b>|<i>/);
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });
  it('a section id becomes a safe anchor', () => {
    const html = renderToStaticMarkup(createElement(AddedSection, { section: { id: 'a" onclick="x', title: 'T', place: 'before_debate', text: 'A fact.[1]' } }));
    expect(html).not.toMatch(/ onclick=/);
    expect(html).toMatch(/id="added-a-onclick-x"/);
  });
  it('citation markers are detected only when present', () => {
    expect(hasCitationMarkers('No markers here.')).toBe(false);
    expect(hasCitationMarkers('A fact.[3]')).toBe(true);
  });
});
