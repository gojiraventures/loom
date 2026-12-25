/**
 * Safe removals: hide, never delete. The report data is untouched; a hide list
 * says what readers don't see, and the page renders a filtered copy, so a
 * hidden section leaves no gap (an empty list simply isn't rendered).
 */
import { describe, expect, it } from 'vitest';
import { applyEdits, applyHides, baseName, hiddenCultureBases, planHides, textAt, visibleWords } from './hides';
import type { GateResult, ReportRow } from './types';

function row(): ReportRow {
  return {
    id: '1', topic: 't', slug: 's', title: 'T', published: true,
    synthesized_output: {
      title: 'T', subtitle: 'S', convergence_score: 0, traditions_analyzed: [],
      executive_summary: 'The order kept ledgers.[1] Correct the title in reference [13] to Early Christian Architecture. These are not metaphors.[2]\n\nSecond paragraph stays.[1]',
      key_findings: [{ finding: 'Ledgers survive.[1]', confidence: 0.9, evidence_types: ['textual'] }] as never,
      advocate_case: 'A.[1]', skeptic_case: 'B.[1]',
      jaw_drop_layers: [{ level: 1, title: 'H', content: 'Delete the sentence and its citation marker.', evidence_hook: 'Hook.' }],
      shared_elements_matrix: [], open_questions: [], faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: { Hopi: 'Our ancestors say so.', Sumerian: 'The Sumerian King List names Ziusudra.[1]', Zulu: 'Zulu stories describe a flood.' },
      sources: [
        { title: 'Right book', source_type: 'book', url: 'https://example.org/right', credibility_tier: 2 },
        { title: 'Genesis', source_type: 'website', url: 'https://example.org/album', credibility_tier: 2 },
      ],
    },
    quick_brief: null, driving_question: null, overview_summary: 'Intro.', overview_advocate_summary: null, overview_skeptic_summary: null,
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null,
    selected_components: [{ id: 'tradition_deep_dive', enabled: true, data: { traditions: [{ name: 'Hopi', narrative: 'Our ancestors say so.' }, { name: 'Maya', narrative: 'The Popol Vuh describes it.[1]' }] } }],
  };
}

function gate(): GateResult {
  return {
    slug: 's', title: 'T', pass: false, notes: [], ran_at: '', checker_model: 'x', content_hash: '',
    blockers: [
      { check: 'leaked_notes', path: 'executive_summary', where: 'Research summary', reason: 'Contains an editor\'s repair instruction pasted into the text: "Correct the title in reference [13]".', excerpt: 'kept ledgers.[1] Correct the title in reference [13] to Early Christian Architecture. These' },
      { check: 'leaked_notes', path: 'jaw_drop_layers.0.content', where: 'Finding 1 text', reason: 'Contains an editor\'s repair instruction pasted into the text: "Delete the sentence".', excerpt: 'Delete the sentence and its citation marker.' },
      { check: 'first_person', path: 'how_cultures_describe.Hopi', where: 'How cultures describe it: Hopi', reason: 'Speaks as a member of Hopi ("Our").' },
      { check: 'missing_citation', path: 'how_cultures_describe.Zulu', where: 'How cultures describe it: Zulu', reason: 'No source connects Zulu to the topic.' },
      { check: 'first_person', path: '@components.tradition_deep_dive.0', where: 'Tradition deep dive: Hopi', reason: 'Speaks as a member of Hopi ("Our").' },
      { check: 'wrong_source', path: 'sources.1.url', where: 'Source [2]: Genesis', reason: 'The link goes to a different work: a music album.' },
      { check: 'wrong_source', path: 'sources.0.url', where: 'Source [1]: Right book', reason: 'The checker could not confirm the link is the cited work: unsure' },
      { check: 'uncited_fact', path: 'executive_summary', where: 'Research summary', reason: 'x', excerpt: 'The order kept ledgers.' },
    ],
  };
}

describe('safe removals', () => {
  it('plans only the six kinds Mike listed, and only proven wrong links', () => {
    const plan = planHides(row(), gate());
    expect(plan.map((h) => `${h.kind}:${h.path}`).sort()).toEqual([
      'field:@components.tradition_deep_dive.0', 'field:how_cultures_describe.Hopi', 'field:how_cultures_describe.Zulu',
      'link:sources.1.url', 'sentence:executive_summary', 'sentence:jaw_drop_layers.0.content',
    ]);
    expect(plan.find((h) => h.path === 'executive_summary')?.text).toBe('Correct the title in reference [13] to Early Christian Architecture.');
  });

  it('hides without deleting: the original report is unchanged', () => {
    const r = row();
    const before = JSON.stringify(r);
    applyHides(r, planHides(r, gate()));
    expect(JSON.stringify(r)).toBe(before);
  });

  it('the filtered copy drops hidden sentences, entries and links, and leaves no empty pieces', () => {
    const out = applyHides(row(), planHides(row(), gate()));
    expect(out.synthesized_output.executive_summary).toBe('The order kept ledgers.[1] These are not metaphors.[2]\n\nSecond paragraph stays.[1]');
    expect(Object.keys(out.synthesized_output.how_cultures_describe)).toEqual(['Sumerian']);
    expect(out.synthesized_output.jaw_drop_layers).toEqual([]); // the finding was only the instruction: hidden whole
    expect(out.synthesized_output.sources[1]).toMatchObject({ title: 'Genesis', url: null });
    expect(out.synthesized_output.sources[0].url).toBe('https://example.org/right');
    const dd = out.selected_components![0].data as { traditions: { name: string }[] };
    expect(dd.traditions.map((t) => t.name)).toEqual(['Maya']);
  });

  it('a hidden culture entry also leaves the "traditions analyzed" tags, so counts and keywords stay true', () => {
    const r = row();
    r.synthesized_output.traditions_analyzed = ['Hopi', 'Sumerian', 'Zulu', 'Maya'];
    expect(applyHides(r, planHides(r, gate())).synthesized_output.traditions_analyzed).toEqual(['Sumerian', 'Maya']);
  });

  it('a hidden culture leaves the shared-elements grid too; an element no longer shared by two traditions goes', () => {
    const r = row();
    r.synthesized_output.shared_elements_matrix = [
      { element: 'A flood', traditions: { Hopi: true, Sumerian: true, Maya: true } },
      { element: 'A boat', traditions: { Zulu: true, Sumerian: true, Maya: false } },
    ];
    expect(applyHides(r, planHides(r, gate())).synthesized_output.shared_elements_matrix).toEqual([{ element: 'A flood', traditions: { Sumerian: true, Maya: true } }]);
  });

  it('a single grid row or analysed-tradition name can be hidden by index, without touching the stored report', () => {
    const r = row();
    r.synthesized_output.traditions_analyzed = ['Aboriginal Australian', 'Mongol', 'Persian', 'Chinese'];
    r.synthesized_output.shared_elements_matrix = [
      { element: 'Political fragmentation', traditions: { Mongol: true, Persian: true } },
      { element: 'Oral flood memory', traditions: { 'Aboriginal Australian': true, Mongol: true, Persian: true } },
      { element: 'Steppe empire', traditions: { Mongol: true, Persian: true, Chinese: true } },
    ];
    const shown = applyHides(r, [
      { kind: 'field', path: 'shared_elements_matrix.0', why: 'removed_claim', reason: 'x' },
      { kind: 'field', path: 'traditions_analyzed.0', why: 'removed_claim', reason: 'x' },
    ]);
    expect(shown.synthesized_output.traditions_analyzed).toEqual(['Mongol', 'Persian', 'Chinese']);
    expect(shown.synthesized_output.shared_elements_matrix.map((m) => m.element)).toEqual(['Oral flood memory', 'Steppe empire']);
    expect(Object.keys(shown.synthesized_output.shared_elements_matrix[0].traditions)).toEqual(['Mongol', 'Persian']);
    expect(r.synthesized_output.shared_elements_matrix).toHaveLength(3);
  });

  it('Great Flood quick brief: raw markdown is cleaned and a bold line repeating the title is dropped', () => {
    const r = row();
    r.quick_brief = '**The Great Flood: Cross-Civilizational Evidence**\n\nThere was no single flood.[1] **One source, no corroboration.** The legend traces to one man.';
    expect(applyHides(r, []).quick_brief).toBe('There was no single flood.[1] One source, no corroboration. The legend traces to one man.');
  });

  it('Great Flood Finding 1: a text that opens mid-sentence loses the fragment', () => {
    const r = row();
    r.synthesized_output.jaw_drop_layers[0].content = 'and coastal areas now submerged; Nunn and Reid estimated how much lower the sea was.[5] Nunn and Reid documented 21 traditions.[5]';
    const g = gate();
    g.blockers.push({ check: 'cut_off', path: 'jaw_drop_layers.0.content', where: 'Finding 1 text', reason: 'The text starts mid-sentence.' });
    const out = applyHides(r, planHides(r, g).filter((h) => h.why === 'cut_off'));
    expect(out.synthesized_output.jaw_drop_layers[0].content).toBe('Nunn and Reid documented 21 traditions.[5]');
  });

  it('scores are never shown', () => {
    const out = applyHides(row(), []);
    expect(out.synthesized_output.key_findings[0]).not.toHaveProperty('confidence');
  });

  it('counts how much of the page is left', () => {
    const r = row();
    const before = visibleWords(r);
    const after = visibleWords(applyHides(r, planHides(r, gate())));
    expect(after).toBeLessThan(before);
    expect(after).toBeGreaterThan(0);
  });
});

describe('verified repairs (preview only)', () => {
  it('replaces a culture entry with its verified rewrite, renames it, fixes a citation and adds a source, without touching the stored report', () => {
    const r = row();
    const before = JSON.stringify(r);
    const out = applyEdits(r, [
      { kind: 'culture', from: 'Sumerian', to: 'Sumerian (King List)', text: 'The King List names Ziusudra.[3]' },
      { kind: 'source', index: 1, set: { title: 'The Book of Genesis (King James Version)', url: 'https://example.org/kjv' } },
      { kind: 'add_source', source: { title: 'Popol Vuh', author: 'Allen J. Christenson (translator)', year: 2007, source_type: 'sacred_text', url: 'https://example.org/pv', credibility_tier: 2 } },
    ]);
    expect(JSON.stringify(r)).toBe(before);
    expect(out.synthesized_output.how_cultures_describe).toMatchObject({ 'Sumerian (King List)': 'The King List names Ziusudra.[3]' });
    expect(out.synthesized_output.how_cultures_describe).not.toHaveProperty('Sumerian');
    expect(Object.keys(out.synthesized_output.how_cultures_describe)).toEqual(['Hopi', 'Sumerian (King List)', 'Zulu']);
    expect(out.synthesized_output.sources[1]).toMatchObject({ title: 'The Book of Genesis (King James Version)', url: 'https://example.org/kjv' });
    expect(out.synthesized_output.sources).toHaveLength(3);
  });
});

describe('hidden cultures leave every list (round 3)', () => {
  it('Great Flood: a switched-off deep dive does not keep a hidden culture in the grid; names match on their base', () => {
    const r = row();
    r.selected_components = [{ id: 'tradition_deep_dive', enabled: false, data: { traditions: [{ name: 'Hopi', narrative: 'x' }] } }];
    r.synthesized_output.how_cultures_describe = { Hopi: 'Our story.', 'Narrangga (Aboriginal Australian)': 'The old people tell.', Sumerian: 'Cited.[1]' };
    r.synthesized_output.shared_elements_matrix = [{ element: 'Flood', traditions: { Hopi: true, Narrangga: true, Sumerian: true, Maya: true } }];
    const hides = [
      { kind: 'field' as const, path: 'how_cultures_describe.Hopi', why: 'first_person' as const, reason: 'x' },
      { kind: 'field' as const, path: 'how_cultures_describe.Narrangga (Aboriginal Australian)', why: 'missing_citation' as const, reason: 'x' },
    ];
    expect(applyHides(r, hides).synthesized_output.shared_elements_matrix).toEqual([{ element: 'Flood', traditions: { Sumerian: true, Maya: true } }]);
    expect([...hiddenCultureBases(hides)].sort()).toEqual(['hopi', 'narrangga']);
    expect(baseName('Anishinaabe (Ojibwe, Odawa, Potawatomi)')).toBe('anishinaabe');
  });

  it('a renamed entry is renamed in the grid too', () => {
    const r = row();
    r.synthesized_output.shared_elements_matrix = [{ element: 'Flood', traditions: { Sumerian: true, Hopi: true } }];
    const out = applyEdits(r, [{ kind: 'culture', from: 'Sumerian', to: 'Sumerian (King List)', text: 'x.[1]' }]);
    expect(out.synthesized_output.shared_elements_matrix[0].traditions).toEqual({ 'Sumerian (King List)': true, Hopi: true });
  });
});

describe('round 4 (24 Dec)', () => {
  it('a culture entry backed by one source throughout cites it once, at the end', () => {
    const r = row();
    r.synthesized_output.how_cultures_describe = { Israelite: 'Noah found grace.[2] The rain fell forty days.[2] The ark rested on Ararat.[2]', Mixed: 'One.[1] Two.[2]' };
    const out = applyHides(r, []).synthesized_output.how_cultures_describe;
    expect(out.Israelite).toBe('Noah found grace. The rain fell forty days. The ark rested on Ararat.[2]');
    expect(out.Mixed).toBe('One.[1] Two.[2]');
  });

  it('a text correction replaces exact words; a missing target is an error, never a guess', () => {
    const r = row();
    const out = applyEdits(r, [{ kind: 'text', path: 'advocate_case', from: 'A.[1]', to: 'A, corrected.[1]' }]);
    expect(out.synthesized_output.advocate_case).toBe('A, corrected.[1]');
    expect(() => applyEdits(r, [{ kind: 'text', path: 'advocate_case', from: 'not there', to: '' }])).toThrow(/not found/);
  });

  it('removing a source drops its markers and renumbers the later ones everywhere', () => {
    const r = row();
    r.synthesized_output.sources.push({ title: 'Third', source_type: 'book', url: null, credibility_tier: 2 } as never);
    r.synthesized_output.executive_summary = 'A.[1] B.[2] C.[3] D.[2][3]';
    const out = applyEdits(r, [{ kind: 'remove_source', index: 1 }]);
    expect(out.synthesized_output.sources.map((s) => s.title)).toEqual(['Right book', 'Third']);
    expect(out.synthesized_output.executive_summary).toBe('A.[1] B. C.[2] D.[2]');
    // A removed marker takes its leading space with it (bug: "the Timurid Empire , Samarkand").
    r.synthesized_output.advocate_case = 'Civilizations - the Timurid Empire [2], Samarkand, Bukhara [1, 2] - are underrepresented.';
    expect(applyEdits(r, [{ kind: 'remove_source', index: 1 }]).synthesized_output.advocate_case).toBe('Civilizations - the Timurid Empire, Samarkand, Bukhara [1] - are underrepresented.');
  });

  it('an emptied list item or finding is dropped, with its overview explanation', () => {
    const r = row();
    r.synthesized_output.open_questions = ['Keep?', 'Drop?'];
    r.synthesized_output.jaw_drop_layers.push({ level: 2, title: 'Second', content: 'Two.[1]', evidence_hook: 'Hook two.' });
    r.overview_findings = ['Expl one', 'Expl two'];
    const out = applyEdits(r, [{ kind: 'text', path: 'open_questions.1', from: 'Drop?', to: '' }, { kind: 'hide_finding', index: 0 }]);
    expect(out.synthesized_output.open_questions).toEqual(['Keep?']);
    expect(out.synthesized_output.jaw_drop_layers.map((l) => l.title)).toEqual(['Second']);
    expect(out.overview_findings).toEqual(['Expl two']);
  });

  it('a culture entry can be moved first (Gilgamesh on the short page)', () => {
    const out = applyEdits(row(), [{ kind: 'culture', from: 'Zulu', text: 'Zulu stories.[1]', first: true }]);
    expect(Object.keys(out.synthesized_output.how_cultures_describe)[0]).toBe('Zulu');
  });
});

describe('permanent check: a removed finding takes its linking lines with it (24 Dec)', () => {
  it('Tartaria: hiding finding 2 drops the connectors into and out of it', () => {
    const r = row();
    r.synthesized_output.jaw_drop_layers = ['Maps', 'Aboriginal memory', 'Mongols'].map((t, i) => ({ level: i, title: t, content: `${t}.[1]`, evidence_hook: 'Hook.' }));
    r.finding_connectors = ['So the maps fail the theory. But real ancient memory is far stranger.', 'That finding redefines what oral traditions can preserve.'];
    r.overview_findings = ['A', 'B', 'C'];
    const out = applyEdits(r, [{ kind: 'hide_finding', index: 1 }]);
    expect(out.finding_connectors).toEqual(['', '']);
    expect(out.synthesized_output.jaw_drop_layers.map((l) => l.title)).toEqual(['Maps', 'Mongols']);
  });
});

describe('fill an empty field (25 Dec)', () => {
  it('sets a field that is empty, and refuses to overwrite one that has text', () => {
    const r = { synthesized_output: { sources: [], jaw_drop_layers: [], how_cultures_describe: {} }, overview_advocate_summary: null, overview_skeptic_summary: 'Already written.' } as unknown as ReportRow;
    const out = applyEdits(r, [{ kind: 'set', path: '@overview_advocate_summary', to: 'New summary.' }]);
    expect(out.overview_advocate_summary).toBe('New summary.');
    expect(() => applyEdits(r, [{ kind: 'set', path: '@overview_skeptic_summary', to: 'x' }])).toThrow(/not empty/);
  });
});

describe('component text: deep dives and the debate panel (25 Dec)', () => {
  const r = () => ({
    synthesized_output: { sources: [], jaw_drop_layers: [], how_cultures_describe: {} },
    selected_components: [
      { id: 'tradition_deep_dive', enabled: true, data: { traditions: [{ name: 'Olmec', narrative: 'Among the figurines we find beings. More text here.' }] } },
      { id: 'debate_simulator', enabled: true, data: { advocate: { paragraphs: ['First paragraph. A confidence level of 0.62 is appropriate here.', 'Second paragraph (finding 99d9e9ae) ends.'] }, skeptic: { paragraphs: ['Skeptic.'] } } },
    ],
  }) as unknown as ReportRow;
  it('reads and edits a deep-dive narrative', () => {
    const out = applyEdits(r(), [{ kind: 'text', path: '@components.tradition_deep_dive.0', from: 'Among the figurines we find beings.', to: 'The figurines include beings.' }]);
    expect(textAt(out, '@components.tradition_deep_dive.0')).toBe('The figurines include beings. More text here.');
  });
  it('edits the debate panel and keeps its paragraphs', () => {
    const out = applyEdits(r(), [
      { kind: 'text', path: '@components.debate_simulator.advocate', from: ' A confidence level of 0.62 is appropriate here.', to: '' },
      { kind: 'text', path: '@components.debate_simulator.advocate', from: ' (finding 99d9e9ae)', to: '' },
    ]);
    const paras = (out.selected_components!.find((c) => c.id === 'debate_simulator')!.data as { advocate: { paragraphs: string[] } }).advocate.paragraphs;
    expect(paras).toEqual(['First paragraph.', 'Second paragraph ends.']);
  });
  it('hides a sentence inside the debate panel', () => {
    const out = applyHides(r(), [{ kind: 'sentence', path: '@components.debate_simulator.advocate', text: 'A confidence level of 0.62 is appropriate here.', why: 'leaked_notes', reason: 'score' }]);
    expect(textAt(out, '@components.debate_simulator.advocate')).not.toMatch(/0\.62/);
  });
});

describe('remove one list item (25 Dec, Paperclip short page misaligned)', () => {
  it('drops the item so the explanations after it move up under the right headings', () => {
    const r = { synthesized_output: { sources: [], jaw_drop_layers: [], how_cultures_describe: {} }, overview_findings: ['A.', 'AI refused.', 'Avrocar.'] } as unknown as ReportRow;
    expect(applyEdits(r, [{ kind: 'remove_item', path: '@overview_findings', index: 1, expect: 'AI refused.' }]).overview_findings).toEqual(['A.', 'Avrocar.']);
    expect(() => applyEdits(r, [{ kind: 'remove_item', path: '@overview_findings', index: 1, expect: 'Something else.' }])).toThrow(/does not start with/);
  });
});

describe('explanations paired by finding title (25 Dec, Paperclip)', () => {
  const r = () => ({ synthesized_output: { sources: [], how_cultures_describe: {}, jaw_drop_layers: [{ title: 'Paperback' }, { title: 'Avrocar' }, { title: 'Bell' }] }, overview_findings: ['Paperback text.', 'AI refused.', 'Avrocar text.'] }) as unknown as ReportRow;
  it('places each explanation under its own finding, and none where none is paired', () => {
    const out = applyEdits(r(), [{ kind: 'pair_explanations', pairs: [{ title: 'Paperback', text: 'Paperback text.' }, { title: 'Avrocar', text: 'Avrocar text.' }] }]);
    expect(out.overview_findings).toEqual(['Paperback text.', 'Avrocar text.', null]);
  });
  it('refuses a title that is not a finding', () => {
    expect(() => applyEdits(r(), [{ kind: 'pair_explanations', pairs: [{ title: 'Nope', text: 'x' }] }])).toThrow(/no finding titled/);
  });
});

describe('hide the whole debate panel (25 Dec, Nature\'s Exit)', () => {
  it('switches the panel off so neither side shows', () => {
    const r = { synthesized_output: { sources: [], how_cultures_describe: {}, jaw_drop_layers: [] }, selected_components: [{ id: 'debate_simulator', enabled: true, data: { advocate: { paragraphs: ['A.'] }, skeptic: { paragraphs: ['S.'] } } }] } as unknown as ReportRow;
    const out = applyHides(r, [{ kind: 'field', path: '@components.debate_simulator', why: 'missing_citation', reason: 'claims rested on internal IDs' }]);
    expect(out.selected_components!.find((c) => c.id === 'debate_simulator')!.enabled).toBe(false);
  });
});
