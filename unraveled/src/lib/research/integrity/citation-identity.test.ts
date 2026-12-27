import { describe, expect, it } from 'vitest';
import { checkCitationIdentity, doiOf, removeInventedSources, surnames, type LookupDoi } from './citation-identity';

// Real cases found by the 27 Dec source audit, with the registry's answers written in.
const REGISTRY: Record<string, { title: string; families: string[]; year: number } | null> = {
  '10.1145/3442188.3445922': { title: 'On the Dangers of Stochastic Parrots', families: ['Bender', 'Gebru', 'McMillan-Major'], year: 2021 },
  '10.1073/pnas.1719962115': { title: 'Early fossil record of Euarthropoda and the Cambrian Explosion', families: ['Daley', 'Antcliffe', 'Drage'], year: 2018 },
  '10.1126/sciadv.1500155': null,
  '10.1073/pnas.2025334119': { title: 'Algorithmic amplification of politics on Twitter', families: ['Huszár', 'Ktena', "O'Brien"], year: 2021 },
  '10.1038/nature05357': { title: 'Decoding the ancient Greek astronomical calculator known as the Antikythera Mechanism', families: ['Freeth', 'Bitsakis'], year: 2006 },
};
const lookup: LookupDoi = async (doi) => (doi in REGISTRY ? REGISTRY[doi] : 'unavailable');

describe('a citation must be the work at its link (Mike, 27 Dec)', () => {
  it('a real DOI under an invented title fails', async () => {
    const r = await checkCitationIdentity({ title: 'Generative AI and the Future of Online Information Ecosystems', author: 'Bender, Emily M. et al.', year: 2021, url: 'https://dl.acm.org/doi/10.1145/3442188.3445922' }, { lookupDoi: lookup });
    expect(r.status).toBe('mismatch');
  });
  it('a DOI that belongs to an unrelated paper fails', async () => {
    const r = await checkCitationIdentity({ title: "A paleogenomic perspective on the enigma of the two 'founders' of the Paracas culture", author: 'Lars Fehren-Schmitz et al.', year: 2018, url: 'https://www.pnas.org/doi/10.1073/pnas.1719962115' }, { lookupDoi: lookup });
    expect(r.status).toBe('mismatch');
  });
  it('a DOI that is not registered fails', async () => {
    const r = await checkCitationIdentity({ title: 'A Paleogenomic Reconstruction', author: 'Fehren-Schmitz', year: 2015, url: 'https://www.science.org/doi/10.1126/sciadv.1500155' }, { lookupDoi: lookup });
    expect(r.status).toBe('not_found');
  });
  it('the right work passes, even with a year one off and an "et al." author list', async () => {
    const r = await checkCitationIdentity({ title: 'Algorithmic Amplification of Politics on Twitter', author: 'Huszar et al. (Twitter/X Research)', year: 2022, url: 'https://www.pnas.org/doi/10.1073/pnas.2025334119' }, { lookupDoi: lookup });
    expect(r.status).toBe('ok');
  });
  it('a registry that does not answer is "unchecked", never a pass', async () => {
    const r = await checkCitationIdentity({ title: 'X', url: 'https://doi.org/10.9999/unknown' }, { lookupDoi: lookup });
    expect(r.status).toBe('unchecked');
  });
  it('a readable page with neither the title nor an author fails; one with the title passes', async () => {
    const cite = { title: 'Epistemically Cocooned: The Unfalsifiability Problem in Misinformation Research', author: 'Roozenbeek, van der Linden', year: 2022, url: 'https://www.nature.com/articles/s41562-022-01388-6' };
    expect((await checkCitationIdentity(cite, { lookupDoi: lookup, pageTitle: 'Combining interventions to reduce the spread of viral misinformation', pageText: 'Misinformation spreads quickly on social media. Bak-Coleman and colleagues model interventions.' })).status).toBe('mismatch');
    expect((await checkCitationIdentity({ ...cite, title: 'Combining interventions to reduce the spread of viral misinformation' }, { lookupDoi: lookup, pageTitle: 'Combining interventions to reduce the spread of viral misinformation', pageText: '...' })).status).toBe('ok');
  });
  it('reads DOIs from publisher links and strips suffixes', () => {
    expect(doiOf('https://www.nature.com/articles/s40494-025-01605-1.pdf')).toBe(null);
    expect(doiOf('https://www.tandfonline.com/doi/full/10.1080/00049182.2015.1077539')).toBe('10.1080/00049182.2015.1077539');
    expect(doiOf('https://doi.org/10.1038/s40494-025-01605-1.pdf')).toBe('10.1038/s40494-025-01605-1');
  });
  it('organisations and "et al." give no surnames to compare', () => {
    expect(surnames('U.S. Senate Select Committee on Intelligence')).toEqual([]);
    expect(surnames('Huszar et al. (Twitter/X Research)')).toEqual([]);
    expect(surnames('Stella, M, Ferrara, E, De Domenico, M.')).toEqual(expect.arrayContaining(['stella', 'ferrara', 'domenico']));
  });
});

describe('the report generator never saves an invented source', () => {
  it('drops sources whose DOI is not registered or belongs to another work, keeps the rest', async () => {
    const r = await removeInventedSources([
      { title: 'Decoding the ancient Greek astronomical calculator known as the Antikythera Mechanism', author: 'T. Freeth et al.', year: 2006, url: 'https://www.nature.com/articles/nature05357' },
      { title: 'Generative AI and the Future of Online Information Ecosystems', author: 'Bender, Emily M.', year: 2021, url: 'https://dl.acm.org/doi/10.1145/3442188.3445922' },
      { title: 'A Paleogenomic Reconstruction', author: 'Fehren-Schmitz', year: 2015, url: 'https://www.science.org/doi/10.1126/sciadv.1500155' },
      { title: 'A book with no link', author: 'Someone', year: 1999, url: null },
    ], lookup);
    expect(r.sources.map((s) => s.title)).toEqual(['Decoding the ancient Greek astronomical calculator known as the Antikythera Mechanism', 'A book with no link']);
    expect(r.removed).toHaveLength(2);
  });
});
