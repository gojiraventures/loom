import { describe, expect, it } from 'vitest';
import { orphanQuestions, sourceDetailConflicts, surnames, unmatchedNames } from './consistency';
import type { ReportRow } from './types';

type Source = ReportRow['synthesized_output']['sources'][number];
const src = (s: Partial<Source>): Source => ({ title: 'T', author: null, year: null, url: null, source_type: 'journal', credibility_tier: 1, ...s } as Source);
const NUNN = src({ title: 'Aboriginal Memories of Inundation of the Australian Coast Dating from More than 7000 Years Ago', author: 'Patrick D. Nunn and Nicholas J. Reid', year: 2016, page_or_section: 'Australian Geographer 47(1):11-47' });

describe('surnames', () => {
  it('reads common author formats', () => {
    expect(surnames('Patrick D. Nunn and Nicholas J. Reid')).toEqual(['Nunn', 'Reid']);
    expect(surnames('Reid, Nicholas; Nunn, Patrick D.; Sharpe, Margaret')).toEqual(['Reid', 'Nunn', 'Sharpe']);
    expect(surnames('Morishima, Kunihiro, et al.')).toEqual(['Morishima']);
    expect(surnames('Helms, Richard with Hood, William')).toEqual(['Helms', 'Hood']);
    expect(surnames('U.S. Senate')).toEqual(['Senate'].filter(() => false));
  });
});

describe('same source cited with different details', () => {
  it('flags a card that gives another journal (the Great Flood Patrick Nunn card, 25 Dec)', () => {
    const out = sourceDetailConflicts([NUNN], [{ where: 'Card: Patrick Nunn', subject: 'Patrick Nunn', text: 'Co-authored the 2016 Journal of Quaternary Science study corroborating Aboriginal Australian flood narratives with geological sea-level data.' }]);
    expect(out).toHaveLength(1);
    expect(out[0].reason).toMatch(/journal "Journal of Quaternary Science"/);
  });
  it('flags prose that gives another year for the only listed work by those authors', () => {
    const out = sourceDetailConflicts([{ ...NUNN, year: 2015 }], [{ where: 'Case for', text: 'The corroboration of these narratives (Nunn and Reid, Australian Geographer, 2016) [9] is cited.' }]);
    expect(out.map((x) => x.reason).join()).toMatch(/year 2016/);
  });
  it('flags a book cited with another year by title (Christianity: Metzger 1987 vs 1997)', () => {
    const out = sourceDetailConflicts([src({ title: 'The Canon of the New Testament: Its Origin, Development, and Significance', author: 'Bruce M. Metzger', year: 1997, source_type: 'book' })],
      [{ where: 'Case against', text: "The literature, from Bruce Metzger's 'The Canon of the New Testament' (1987) onward, agrees." }]);
    expect(out).toHaveLength(1);
  });
  it('flags a parenthetical citation naming another journal (Shroud: Applied Optics listed, Canadian forensic journal cited)', () => {
    const out = sourceDetailConflicts([src({ title: 'Chemical Investigation of the Shroud of Turin', author: 'Heller, J.H. and Adler, A.D.', year: 1981, page_or_section: 'Applied Optics, Vol. 20, No. 12' })],
      [{ where: 'Key finding 1', text: 'Findings were published in peer-reviewed literature (Heller and Adler, Journal of the Canadian Society of Forensic Science, 1981; Jumper et al., 1984).' }]);
    expect(out[0].reason).toMatch(/Canadian Society of Forensic Science/);
  });
  it('ignores the year of an event and a paper by someone else (Heyerdahl 1970 voyage; the retracted 2023 paper)', () => {
    expect(sourceDetailConflicts([src({ title: 'The Ra Expeditions', author: 'Thor Heyerdahl', year: 1971, source_type: 'book' })],
      [{ where: 'Key finding 6', text: "Thor Heyerdahl's Ra II expedition (1970) crossed the Atlantic from Safi to Barbados." }])).toEqual([]);
    expect(sourceDetailConflicts([src({ title: 'Retraction: Geo-archaeological prospecting of Gunung Padang', author: 'Wiley / Archaeological Prospection editors', year: 2024, source_type: 'website' as never })],
      [{ where: 'Key finding 2', text: 'The 2023 paper in Archaeological Prospection was formally retracted by publisher Wiley in 2024.' }])).toEqual([]);
  });
  it('flags the same work listed twice with different years', () => {
    const out = sourceDetailConflicts([NUNN, { ...NUNN, year: 2015 }], []);
    expect(out[0].reason).toMatch(/listed more than once/);
  });
  it('passes matching citations and leaves other works by the same author alone', () => {
    expect(sourceDetailConflicts([NUNN], [{ where: 'Finding 1', text: 'Nunn and Reid (2016), in Australian Geographer, documented at least 21 such traditions.' }])).toEqual([]);
    // Years in a sentence about events, not citations of the work
    expect(sourceDetailConflicts([src({ title: 'The Problem of Increasing Human Energy', author: 'Nikola Tesla', year: 1900, source_type: 'magazine' as never })],
      [{ where: 'Quick brief', text: 'Tesla died on January 7, 1943.' }])).toEqual([]);
  });
});

const report = (cultures: Record<string, string>): ReportRow => ({ synthesized_output: { how_cultures_describe: cultures } } as unknown as ReportRow);

describe('open questions about what the page no longer covers', () => {
  it('flags an indigenous-knowledge question when every culture entry is hidden (MKUltra open question 5)', () => {
    const q = [{ where: 'Open question 5', text: 'What techniques were extracted from indigenous knowledge systems for use in MKUltra subprojects?' }];
    expect(orphanQuestions(report({ Shuar: 'x', Mazatec: 'y' }), report({}), 'MKUltra was a CIA project. Subprojects involved universities.', q)).toHaveLength(1);
  });
  it('flags a question naming a hidden or renamed culture that the page no longer mentions', () => {
    const q = [{ where: 'Open question 7', text: 'How does the Atrahasis account differ from Genesis?' }];
    expect(orphanQuestions(report({ 'Babylonian (Atrahasis/Gilgamesh)': 'x' }), report({ 'Babylonian (Gilgamesh)': 'y' }), 'Gilgamesh and Genesis.', q)[0].reason).toMatch(/Atrahasis/);
  });
  it('passes when the page still discusses it', () => {
    const q = [{ where: 'Open question 1', text: 'Which Shuar practices predate contact?' }];
    expect(orphanQuestions(report({ Shuar: 'x' }), report({}), 'The Shuar are discussed in finding 2.', q)).toEqual([]);
  });
  it('notes proper names that appear nowhere else on the page', () => {
    expect(unmatchedNames('Genesis and Gilgamesh.', [{ where: 'Open question 2', text: 'Why do traditions in Sub-Saharan Africa differ?' }])[0].reason).toMatch(/Sub-Saharan Africa/);
  });
});
