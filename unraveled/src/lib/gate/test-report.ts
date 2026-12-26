/** Shared by the gate tests: a report that passes every code check. */
import type { ReportRow } from './types';

export const INTRO = 'In 1953 the CIA began MKUltra, a secret program to test drugs, hypnosis and isolation on people, often without their consent. ' +
  'It ran through universities, hospitals and prisons in the United States and Canada for two decades. Most of its files were destroyed in 1973 on the order of director Richard Helms. ' +
  'What we know comes from about 20,000 financial records found by accident in 1977, from Senate hearings that year, and from the people who were tested. ' +
  'This report follows that paper trail: who ran the work, which institutions took the money, what happened to the subjects, and why the gaps in the record still matter for anyone trying to judge the program today.';

/** A clean report: must pass every code check. */
export function clean(): ReportRow {
  return {
    id: '1', topic: 't', slug: 'clean', title: 'Clean report', published: true,
    synthesized_output: {
      title: 'Clean report', subtitle: 'A subtitle.', executive_summary: 'The program was approved in 1953.[1] Its records were destroyed in 1973.[2]',
      report_type: 'historical', convergence_score: 0,
      key_findings: [{ finding: 'The program was approved in 1953.[1]', evidence_types: ['textual'] }] as never,
      traditions_analyzed: [], advocate_case: 'The records show deliberate concealment.[2]', skeptic_case: 'Much of the record was lost, so scale is uncertain.[2]',
      jaw_drop_layers: [
        { level: 1, title: 'The Records Survived by Accident', content: 'Seven boxes of financial records were found in 1977 during a FOIA search.[1] They had not been indexed under the program name.[2]', evidence_hook: 'The financial records survived because they were filed under another name.' },
      ],
      shared_elements_matrix: [], open_questions: ['How many subprojects involved prisoners?'],
      faith_perspectives: {}, legendary_patterns: [], circumstantial_convergence: [], powerful_open_questions: [],
      how_cultures_describe: {
        'Vedic Hinduism': "The Rig Veda's Soma hymn (8.48) has the worshippers say, 'We have drunk Soma and become immortal,' which Wendy Doniger reads as describing an altered state.[1]",
      },
      sources: [
        { title: 'Project MKUltra hearing', author: 'US Senate', year: 1977, source_type: 'government_record', url: 'https://example.org/a', credibility_tier: 1 },
        { title: 'The Search for the Manchurian Candidate', author: 'John Marks', year: 1979, source_type: 'book', url: 'https://example.org/b', credibility_tier: 2 },
      ],
    },
    quick_brief: null, driving_question: 'What survived?', overview_summary: INTRO, overview_advocate_summary: 'The records show deliberate concealment.', overview_skeptic_summary: 'Much of the record was lost, so the scale is uncertain.',
    overview_findings: null, narrative_bridge: null, finding_connectors: null, debate_intro: null, section_transitions: null, origin_context: null,
    selected_components: [],
  };
}

