import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { applyEdits, applyHides, textAt, type Edit } from './hides';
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

describe('plan sections, review fixes (R53 A)', () => {
  const k = (key: string, url: string) => src(key, url);
  it('A1: keys survive edits applied one at a time (keepEmpty), as the preview builder does', () => {
    const edits: Edit[] = [k('a', 'https://example.org/key-a'), { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@a]' }, { kind: 'text', path: '@added_sections.0.text', from: 'A fact.', to: 'A fact, again.[@a]' }];
    let step = clean();
    for (const e of edits) step = applyEdits(step, [e], { keepEmpty: true });
    const n = clean().synthesized_output.sources.length + 1;
    expect(step.added_sections![0].text).toBe(`A fact, again.[${n}][${n}]`);
    expect(JSON.stringify(applyEdits(clean(), edits).added_sections)).toBe(JSON.stringify(step.added_sections));
  });
  it('A1: the gate and the admin preview apply the whole plan in one call, and keys work there', () => {
    const page = require('node:fs').readFileSync('src/lib/gate/release.ts', 'utf8') as string;
    expect(page).toMatch(/applyHides\(applyEdits\(v\.report, plan\.edits\), plan\.hides\)/);
    const out = applyEdits(clean(), [k('a', 'https://example.org/key-a'), { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@a]' }]);
    expect(out.added_sections![0].text).toMatch(/\[\d+\]$/);
  });
  it('A3: lists of numbers and of keys are supported, and come out as separate markers', () => {
    const out = applyEdits(clean(), [k('a', 'https://example.org/key-a'), k('b', 'https://example.org/key-b'), { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'One.[@a, @b] Two.[1, 2] Three.[@a, 2]' }]);
    const n = clean().synthesized_output.sources.length;
    expect(out.added_sections![0].text).toBe(`One.[${n + 1}][${n + 2}] Two.[1, 2] Three.[${n + 1}][2]`);
    expect(hasCitationMarkers('Two.[1, 2]')).toBe(true);
  });
  it('regression: a live plan whose find text contains a number list still applies (rome-to-rome, tartaria, shroud)', () => {
    const r = clean();
    r.synthesized_output.executive_summary = 'A claim.[1, 2] Another.[1][2]';
    const out = applyEdits(r, [{ kind: 'text', path: 'executive_summary', from: 'A claim.[1, 2]', to: 'A fixed claim.[1, 2]' }, { kind: 'text', path: 'executive_summary', from: 'Another.[1][2]', to: 'Another one.[1][2]' }]);
    expect(out.synthesized_output.executive_summary).toBe('A fixed claim.[1, 2] Another one.[1][2]');
  });
  it('A3: anything like a key left unresolved is refused, never shown', () => {
    expect(() => applyEdits(clean(), [{ kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[1] And [@ a].' }])).toThrow(/unresolved source key/);
    expect(() => applyEdits(clean(), [{ kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@nope, 1]' }])).toThrow(/unknown source key "nope"/);
  });
  it('A3: a section citing only a list still counts as cited', () => {
    expect(() => applyEdits(clean(), [{ kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[1, 2]' }])).not.toThrow();
  });
  it('A4: the "cites no source" check looks at the inserted finding itself, even with a duplicate title', () => {
    const r = clean();
    const title = r.synthesized_output.jaw_drop_layers[0].title;
    expect(() => applyEdits(r, [{ kind: 'add_section', id: 'f', as: 'finding', index: 1, title, text: 'Unsourced.' }])).toThrow(/cites no source/);
  });
  it('A5: removing a source keeps every key pointing at the right source', () => {
    const r = clean();
    const n = r.synthesized_output.sources.length;
    const out = applyEdits(r, [k('a', 'https://example.org/key-a'), { kind: 'remove_source', index: 0 }, { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@a]' }]);
    expect(out.synthesized_output.sources[n - 1].url).toBe('https://example.org/key-a');
    expect(out.added_sections![0].text).toBe(`A fact.[${n}]`);
  });
  it('A5: a key whose source was removed is refused', () => {
    const n = clean().synthesized_output.sources.length;
    expect(() => applyEdits(clean(), [k('a', 'https://example.org/key-a'), { kind: 'remove_source', index: n }, { kind: 'add_section', id: 's', title: 'T', place: 'before_debate', text: 'A fact.[@a]' }])).toThrow(/unknown source key "a"/);
  });
});

describe('inserting a finding: everything counted by position (R53 A2)', () => {
  const base = () => {
    const r = clean();
    const L = r.synthesized_output.jaw_drop_layers;
    while (L.length < 4) L.push({ ...L[0], title: `Finding ${L.length + 1}`, content: `Content ${L.length + 1}.[1]`, level: L.length + 1 });
    r.overview_findings = L.map((_, i) => `Explanation ${i + 1}.[1]`);
    r.finding_connectors = ['After 1.', 'After 2.'];
    return r;
  };
  const add = (index: number): Edit => ({ kind: 'add_section', id: 'n', as: 'finding', index, title: 'New', text: 'New finding.[1]', short: 'New short.[1]' });
  it('levels are renumbered so no two findings share one', () => {
    const out = applyEdits(base(), [add(1)]);
    expect(out.synthesized_output.jaw_drop_layers.map((l) => l.level)).toEqual([1, 2, 3, 4, 5]);
  });
  it('connectors next to the new finding are blanked; the others keep their findings', () => {
    const out = applyEdits(base(), [add(1)]);
    expect(out.finding_connectors).toEqual(['', '', 'After 2.']);
    expect(applyEdits(base(), [add(0)]).finding_connectors).toEqual(['', 'After 1.', 'After 2.']);
    expect(applyEdits(base(), [add(4)]).finding_connectors).toEqual(['After 1.', 'After 2.']);
  });
  it('a hide listed in the plan uses the positions after the insert', () => {
    const out = applyHides(applyEdits(base(), [add(1)]), [{ kind: 'field', path: 'jaw_drop_layers.2.content', why: 'unsupported_claim', reason: 't' } as never]);
    expect(out.synthesized_output.jaw_drop_layers[1].title).toBe('New');
    expect(JSON.stringify(out.synthesized_output.jaw_drop_layers)).not.toContain('Content 2.');
    expect(JSON.stringify(out.synthesized_output.jaw_drop_layers)).toContain('Content 3.');
  });
  it('a text edit after the insert uses the new positions; one before it the old', () => {
    const r = base();
    const t1 = r.synthesized_output.jaw_drop_layers[1].title;
    const out = applyEdits(r, [{ kind: 'text', path: 'jaw_drop_layers.1.title', from: t1, to: 'Edited before' }, add(1), { kind: 'text', path: 'jaw_drop_layers.1.title', from: 'New', to: 'Edited after' }]);
    expect(out.synthesized_output.jaw_drop_layers.map((l) => l.title).slice(0, 3)).toEqual(['The Records Survived by Accident', 'Edited after', 'Edited before']);
  });
  it('the short view may show one more finding when a plan adds one; other reports keep three', () => {
    expect(applyEdits(base(), [add(1)]).added_finding_ids).toEqual(['n']);
    expect(clean().added_finding_ids).toBeUndefined();
    const f = readerFields(applyEdits(base(), [add(1)])).filter((x) => x.path.startsWith('@overview_findings.'));
    expect(f).toHaveLength(4);
    expect(readerFields(base()).filter((x) => x.path.startsWith('@overview_findings.'))).toHaveLength(3);
  });
  it('key findings and cards do not point at findings by position', () => {
    const t = require('node:fs').readFileSync('src/lib/gate/types.ts', 'utf8') as string;
    expect(t).not.toMatch(/finding_index|layer_index/);
  });
});

describe('layout (R53 B)', () => {
  it('B2: a section can sit inside the cultures block; its own title is not shown there, so the gate does not check it', () => {
    const out = applyEdits(clean(), [{ kind: 'add_section', id: 'c', title: 'How Different Cultures Tell It', place: 'in_cultures', text: 'Not seven versions of Noah.[1]' }]);
    const f = readerFields(out);
    expect(f.some((x) => x.path === '@added_sections.0.title')).toBe(false);
    expect(f.some((x) => x.path === '@added_sections.0.text')).toBe(true);
    const page = require('node:fs').readFileSync('src/app/topics/[slug]/page.tsx', 'utf8') as string;
    expect(page.match(/x\.place === 'in_cultures'/g)!.length).toBeGreaterThanOrEqual(3);
  });
  it('B3/B4: paragraph breaks are kept; text without a break renders exactly as before', async () => {
    const { Paras } = await import('@/components/Paras');
    const one = renderToStaticMarkup(createElement(Paras, { text: 'One paragraph.', className: 'c' }));
    expect(one).toBe('<p class="c">One paragraph.</p>');
    const two = renderToStaticMarkup(createElement(Paras, { text: 'First.\n\nSecond.', className: 'c' }));
    expect(two).toBe('<p class="c">First.</p><p class="c mt-3">Second.</p>');
  });
  it('B1: the short view shows four findings only when a plan added one', () => {
    const t = require('node:fs').readFileSync('src/components/topic/TopFindings.tsx', 'utf8') as string;
    expect(t).toMatch(/maxShown = 3/);
    const page = require('node:fs').readFileSync('src/app/topics/[slug]/page.tsx', 'utf8') as string;
    expect(page).toMatch(/maxShown=\{overviewFindingCount\(shown\)\}/);
  });
});
