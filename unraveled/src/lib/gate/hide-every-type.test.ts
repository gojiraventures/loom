import { describe, expect, it } from 'vitest';
import { readerFields } from './fields';
import { applyHides } from './hides';
import { stillShows, verifyHidden, verifyTakenDown, visibleText } from './live-check';
import type { ReportRow } from './types';

// Mike, 27 Dec: "A hide must remove the text and leave no empty box." Every kind of field a reader
// can see is hidden in turn; its text must be gone from every shown field, and nothing left empty.
function report(): ReportRow {
  return {
    id: '1', topic: 't', slug: 's', title: 'Report title', published: true,
    synthesized_output: {
      title: 'Report title', subtitle: 'A subtitle sentence here.', executive_summary: 'Summary alpha one. Summary alpha two.',
      convergence_score: 0, traditions_analyzed: ['Alpha people', 'Beta people'],
      key_findings: [{ finding: 'Key finding bravo one.' }, { finding: 'Key finding bravo two.' }, { finding: 'Key finding bravo three.' }] as never,
      advocate_case: 'Advocate charlie paragraph.', skeptic_case: 'Skeptic delta paragraph.',
      jaw_drop_layers: [
        { level: 1, title: 'Finding echo heading', content: 'Finding echo text one. Finding echo text two.', evidence_hook: 'Pull quote echo line.' },
        { level: 2, title: 'Finding foxtrot heading', content: 'Finding foxtrot text one.', evidence_hook: 'Pull quote foxtrot line.' },
      ],
      shared_elements_matrix: [], open_questions: ['Open question golf one?', 'Open question golf two?'], faith_perspectives: {},
      legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: { 'Alpha people': 'Culture hotel entry text.', 'Beta people': 'Culture india entry text.' },
      where_it_stands: { agreed: ['Agreed juliet one.', 'Agreed juliet two.'], disputed: ['Disputed kilo one.'], unresolved: [], would_settle: [] },
      sources: [],
    } as never,
    quick_brief: 'Quick brief lima text.', driving_question: 'Driving question mike?', overview_summary: 'Intro november text for readers.',
    overview_advocate_summary: 'Teaser oscar for.', overview_skeptic_summary: 'Teaser papa against.',
    overview_findings: ['Explanation quebec one.', 'Explanation quebec two.'], narrative_bridge: 'Bridge romeo text.',
    finding_connectors: ['Connector sierra.'], debate_intro: 'Debate intro tango.', section_transitions: ['Transition uniform.'],
    origin_context: 'Origin victor text.', selected_components: [],
  } as unknown as ReportRow;
}

describe('every kind of hide removes the text and leaves no empty field', () => {
  const r = report();
  const fields = readerFields(r);
  it('covers many field types', () => expect(fields.length).toBeGreaterThan(20));
  for (const f of fields) {
    if (f.path === 'title') continue; // the report title is never hidden on its own (the report is taken down instead)
    it(`${f.path}`, () => {
      const shown = readerFields(applyHides(r, [{ kind: 'field', path: f.path, why: 'overstated', reason: 'test' }]));
      expect(shown.some((x) => x.text.includes(f.text))).toBe(false);
      expect(shown.every((x) => x.text.trim().length > 0)).toBe(true);
    });
  }
  it('hiding one key finding leaves the others in place', () => {
    const shown = readerFields(applyHides(r, [{ kind: 'field', path: 'key_findings.1.finding', why: 'overstated', reason: 'test' }]));
    expect(shown.filter((x) => x.path.startsWith('key_findings')).map((x) => x.text)).toEqual(['Key finding bravo one.', 'Key finding bravo three.']);
  });
  it('a hidden overview explanation keeps the others paired with their findings', () => {
    const out = applyHides(r, [{ kind: 'field', path: '@overview_findings.0', why: 'overstated', reason: 'test' }]);
    expect(out.overview_findings).toEqual([null, 'Explanation quebec two.']);
  });
});

describe('checking the live page after a hide', () => {
  const page = '<html><body><h3>Finding echo heading</h3><p>Pull quote &amp; echo line, with a citation.[3]</p><script>var x="Pull quote foxtrot line."</script></body></html>';
  it('finds text that is still on the page, ignoring tags, entities and citation numbers', () => {
    expect(stillShows(page, 'Pull quote & echo line, with a citation.')).toBe(true);
    expect(visibleText(page)).not.toContain('foxtrot');
  });
  it('does not find text that is gone (scripts do not count)', () => expect(stillShows(page, 'Pull quote foxtrot line.')).toBe(false));
  const fake = (html: string, status = 200) => async (url: string) => ({ ok: status === 200, status: url.includes('revalidate') ? 200 : status, text: async () => html });
  it('reports a clear error when the text is still showing', async () => {
    expect(await verifyHidden('s', 'Finding echo heading', fake(page))).toMatch(/STILL SHOWING on the short page and the full page/);
  });
  it('confirms when the text is gone', async () => expect(await verifyHidden('s', 'Some hidden sentence that is gone.', fake(page))).toBeNull());
  it('a taken-down report must return 404', async () => {
    expect(await verifyTakenDown('s', fake('', 404))).toBeNull();
    expect(await verifyTakenDown('s', fake(page, 200))).toMatch(/still loads/);
  });
});

describe('an item emptied by an edit draws no empty box (Mike, 27 Dec)', () => {
  it('empty key findings, list items and questions are not shown', async () => {
    const { shownItems } = await import('./hides');
    expect(shownItems([{ finding: 'A.' }, { finding: '' }, { finding: '  ' }, { finding: 'B.' }], (k) => k.finding).map((k) => k.finding)).toEqual(['A.', 'B.']);
    expect(shownItems(['Q1?', '', 'Q2?'])).toEqual(['Q1?', 'Q2?']);
    expect(shownItems(null)).toEqual([]);
  });
});
