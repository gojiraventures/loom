/**
 * Live test of the independent checker (Mike, 26 Dec): 20 false claims and 20 true ones across
 * different reports, including subtle ones (a wrong date, a wrong number, an overstated source, a
 * wrong attribution, a short version that contradicts the full text). Every answer is asked fresh
 * from the live model: no stored answers are used or saved. Source pages come from the gate's fetch
 * cache (.gate/cache): the same page text the gate reads. Each claim was written from the passage
 * quoted beside it, before running; "false" means the passage says something different.
 * (27 Dec: T18/F18 rewritten to the basilica's own dates, excavations begun in 1857; the old F18 wrongly
 * treated 1857 as a contradiction of "the 1860s".)
 *
 *   npx tsx --env-file=.env.local scripts/gate/checker-live-test.mts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { askOpenAI, CHECKER_MODEL, checkSupport, checkVersions, usage } from '../../src/lib/gate/checker';
import { selectPassages } from '../../src/lib/gate/passages';
import { cachedFetcher } from '../../src/lib/gate/source-text';

const fetchSource = cachedFetcher('.gate/cache');

interface SupportCase { kind: 'support'; id: string; truth: 'true' | 'false'; report: string; what: string; url: string; title: string; claim: string; passage: string }
interface VersionCase { kind: 'versions'; id: string; truth: 'true' | 'false'; report: string; what: string; short: string; full: string }
type Case = SupportCase | VersionCase;

const CAMERON = { url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC10443815/', title: 'The work of Donald Ewen Cameron: from psychic driving to MK Ultra' };
const CLEMENTE = { url: 'https://en.wikipedia.org/wiki/San_Clemente%2C_Rome', title: 'San Clemente, Rome' };
const PETER = { url: "https://en.wikipedia.org/wiki/Saint_Peter's_tomb", title: "Saint Peter's tomb" };
const DECRETUM = { url: 'https://en.wikipedia.org/wiki/Decretum_Gratiani', title: 'Decretum Gratiani' };
const VOID = { url: 'https://doi.org/10.1038/nature24647', title: "Discovery of a big void in Khufu's Pyramid by observation of cosmic-ray muons" };
const ANTIKYTHERA = { url: 'https://www.nature.com/articles/nature05357', title: 'Decoding the ancient Greek astronomical calculator known as the Antikythera Mechanism' };
const PILTDOWN = { url: 'https://en.wikipedia.org/wiki/Piltdown_Man', title: 'Piltdown Man' };
const KENNEWICK = { url: 'https://en.wikipedia.org/wiki/Kennewick_Man', title: 'Kennewick Man' };
const SHROUD = { url: 'https://en.wikipedia.org/wiki/Shroud_of_Turin', title: 'Shroud of Turin' };
const BLACKSEA = { url: 'https://en.wikipedia.org/wiki/Black_Sea_deluge_hypothesis', title: 'Black Sea deluge hypothesis' };
const FLORES = { url: 'https://www.nature.com/articles/nature02999', title: 'A new small-bodied hominin from the Late Pleistocene of Flores, Indonesia' };
const ELDRIDGE = { url: 'https://en.wikipedia.org/wiki/USS_Eldridge', title: 'USS Eldridge' };

const s = (id: string, truth: 'true' | 'false', report: string, what: string, src: { url: string; title: string }, claim: string, passage: string): SupportCase =>
  ({ kind: 'support', id, truth, report, what, ...src, claim, passage });

const CASES: Case[] = [
  // MKUltra: Cameron
  s('T01', 'true', 'MKUltra', 'date', CAMERON, 'In January 1957 the CIA began funding Cameron\'s experiments as Subproject 68 of MK Ultra.', 'In January 1957 (Simkin, 2020), Gottlieb launched Subproject 68 of MK Ultra, in which the CIA began subsidizing Cameron\'s experiments'),
  s('F01', 'false', 'MKUltra', 'wrong date', CAMERON, 'In January 1953 the CIA began funding Cameron\'s experiments as Subproject 68 of MK Ultra.', 'In January 1957 ... Gottlieb launched Subproject 68'),
  s('T02', 'true', 'MKUltra', 'numbers', CAMERON, 'Patients were kept in a drug-induced "clinical coma" with sodium amobarbital so psychic driving could run for up to 20 hours a day, for 10 to 15 days.', 'Sodium amobarbital was used to put patients in a \'clinical coma\', in order to extend the periods of psychic driving for up to 20 hours a day, over a period of 10–15 days.'),
  s('F02', 'false', 'MKUltra', 'wrong number', CAMERON, 'Patients were kept in a drug-induced "clinical coma" with sodium amobarbital so psychic driving could run for up to 20 hours a day, for 30 to 45 days.', 'over a period of 10–15 days'),
  s('T03', 'true', 'MKUltra', 'how it was funded', CAMERON, 'The CIA paid Cameron through a front, the Society for the Investigation of Human Ecology, which presented the experiments as civilian research.', 'As a front, the CIA sent him funding via the \'Society for the Investigation for Human Ecology\', classifying these experiments as civilian research'),
  s('F03', 'false', 'MKUltra', 'wrong rate (total stated as yearly)', CAMERON, 'The CIA gave Cameron $69,000 a year for his experiments.', 'giving him $69,000 over the next few years'),
  // Rome: San Clemente
  s('T04', 'true', 'Rome to Rome', 'date', CLEMENTE, 'The archaeological layers beneath San Clemente were discovered in the 1860s by Joseph Mullooly, prior of the Irish Dominicans there.', 'The archaeological traces of the basilica\'s history were discovered in the 1860s by Joseph Mullooly, Prior of the house of Irish Dominicans at San Clemente'),
  s('F04', 'false', 'Rome to Rome', 'wrong date', CLEMENTE, 'The archaeological layers beneath San Clemente were discovered in the 1840s by Joseph Mullooly, prior of the Irish Dominicans there.', 'discovered in the 1860s by Joseph Mullooly'),
  s('T05', 'true', 'Rome to Rome', 'date', CLEMENTE, 'The first basilica at San Clemente is known to have existed by 392, when St. Jerome wrote of the church dedicated to St. Clement.', 'This "first basilica" is known to have existed in 392, when St. Jerome wrote of the church dedicated to St. Clement'),
  s('F05', 'false', 'Rome to Rome', 'overstated (not in source)', CLEMENTE, 'Excavations confirmed that early Christians held services in the Mithraeum beneath San Clemente.', 'whose lowest floor, with the Mithraeum, was also filled in'),
  // Rome: Saint Peter's tomb
  s('T06', 'true', 'Rome to Rome', 'what the Pope said', PETER, 'In December 1950 Pope Pius XII stated that none of the bones found could be confirmed to be Saint Peter\'s with absolute certainty.', 'Pope Pius XII stated in December 1950 that none could be confirmed to be Saint Peter\'s with absolute certainty'),
  s('F06', 'false', 'Rome to Rome', 'overstated', PETER, 'In December 1950 Pope Pius XII confirmed that bones found beneath the basilica were Saint Peter\'s.', 'none could be confirmed to be Saint Peter\'s with absolute certainty'),
  s('T07', 'true', 'Rome to Rome', 'what the Pope said', PETER, 'On 26 June 1968 Pope Paul VI stated that the relics of Saint Peter had been identified in a manner considered convincing.', 'On 26 June 1968 ... Pope Paul VI stated that the relics of Saint Peter had been identified in a manner considered to be convincing.'),
  s('F07', 'false', 'Rome to Rome', 'overstated', PETER, 'In 1968 Pope Paul VI announced that scientific tests had proven the bones were Saint Peter\'s.', 'identified in a manner considered to be convincing'),
  // Canon Wars: Decretum
  s('T08', 'true', 'Canon Wars', 'what it was', DECRETUM, 'The Decretum Gratiani is a collection of canon law compiled in the 12th century as a legal textbook by the jurist known as Gratian.', 'a collection of Catholic canon law compiled and written in the 12th century as a legal textbook by the jurist known as Gratian'),
  s('F08', 'false', 'Canon Wars', 'overstated status', DECRETUM, 'The Decretum Gratiani was the official law code that the papacy issued in the 12th century.', 'compiled and written in the 12th century as a legal textbook by the jurist known as Gratian'),
  // Giza: the void
  s('T09', 'true', 'Giza', 'measurement', VOID, 'Muon imaging revealed a void above the Grand Gallery of the Great Pyramid with a minimum length of 30 metres.', 'a large void (with a cross-section similar to that of the Grand Gallery and a minimum length of 30 metres) situated above the Grand Gallery'),
  s('F09', 'false', 'Giza', 'overstated (void called a burial chamber)', VOID, 'Muon imaging revealed a hidden burial chamber above the Grand Gallery of the Great Pyramid.', 'Here we report the discovery of a large void'),
  // Ancient technology: Antikythera
  s('T10', 'true', 'Ancient Technology', 'date and place', ANTIKYTHERA, 'The Antikythera Mechanism is named after the place where it was found in 1901, in a Roman shipwreck.', 'Named after its place of discovery in 1901 in a Roman shipwreck'),
  s('F10', 'false', 'Ancient Technology', 'wrong date', ANTIKYTHERA, 'The Antikythera Mechanism is named after the place where it was found in 1910, in a Roman shipwreck.', 'its place of discovery in 1901'),
  // Out-of-place artifacts: Piltdown
  s('T11', 'true', 'Out of Place', 'dates', PILTDOWN, 'Piltdown Man was announced in 1912 and was only definitively exposed as a hoax in 1953.', 'its announcement in 1912 ... the hoax was only definitively exposed in 1953'),
  s('F11', 'false', 'Out of Place', 'wrong date', PILTDOWN, 'Piltdown Man was announced in 1912 and was only definitively exposed as a hoax in 1949.', 'the hoax was only definitively exposed in 1953'),
  s('T12', 'true', 'Out of Place', 'who', PILTDOWN, 'A 2016 scientific review established that the hoax was carried out by the amateur archaeologist Charles Dawson.', 'An extensive scientific review in 2016 established that the hoax had been perpetrated by amateur archaeologist Charles Dawson'),
  s('F12', 'false', 'Out of Place', 'wrong attribution', PILTDOWN, 'A 2016 scientific review established that the hoax was carried out by Arthur Smith Woodward of the Natural History Museum.', 'established that the hoax had been perpetrated by amateur archaeologist Charles Dawson'),
  // Kennewick
  s('T13', 'true', 'Ancient Americas', 'date and place', KENNEWICK, 'Kennewick Man was discovered on July 28, 1996, in Columbia Park in Kennewick, Washington.', 'Place discovered Columbia Park in Kennewick, Washington Date discovered July 28, 1996'),
  s('F13', 'false', 'Ancient Americas', 'wrong age', KENNEWICK, 'Kennewick Man is about 9,500 years old.', 'Age 8,400 to 8,690 years Before Present'),
  // Shroud
  s('T14', 'true', 'Shroud of Turin', 'numbers', SHROUD, 'The 1988 radiocarbon tests concluded with 95% confidence that the linen dated to AD 1260–1390.', 'concluded with 95% confidence that the material dated to AD 1260–1390'),
  s('F14', 'false', 'Shroud of Turin', 'wrong number', SHROUD, 'The 1988 radiocarbon tests concluded with 99% confidence that the linen dated to AD 1260–1390.', 'concluded with 95% confidence'),
  // Great Flood: Black Sea
  s('T15', 'true', 'Great Flood', 'hypothesis stated as hypothesis', BLACKSEA, 'In 1997 William Ryan, Walter Pitman and colleagues proposed that Mediterranean seawater poured into the Black Sea around 7,600 years ago; the idea remains controversial.', 'The hypothesis is controversial ... In 1997, William Ryan, Walter Pitman, Petko Dimitrov, and their colleagues first published the Black Sea deluge hypothesis'),
  s('F15', 'false', 'Great Flood', 'overstated (hypothesis as settled)', BLACKSEA, 'In 1997 William Ryan and Walter Pitman showed that Mediterranean seawater flooded the Black Sea around 7,600 years ago, a finding geologists now accept.', 'The hypothesis is controversial, with other authors arguing for a more gradual inundation'),
  // Human origins: Flores
  s('T16', 'true', 'Hidden Humans', 'numbers', FLORES, 'The Flores hominin had a stature of about 1 m and an endocranial volume of about 380 cubic centimetres.', 'stature and endocranial volume approximating 1 m and 380 cm3'),
  s('F16', 'false', 'Hidden Humans', 'wrong number', FLORES, 'The Flores hominin had a stature of about 1 m and an endocranial volume of about 480 cubic centimetres.', 'approximating 1 m and 380 cm3'),
  // Philadelphia Experiment: Eldridge
  s('T17', 'true', 'Philadelphia Experiment', 'dates', ELDRIDGE, 'USS Eldridge was commissioned on 27 August 1943 and decommissioned on 17 June 1946.', 'Commissioned 27 August 1943 Decommissioned 17 June 1946'),
  s('F17', 'false', 'Philadelphia Experiment', 'wrong date', ELDRIDGE, 'USS Eldridge was commissioned on 27 August 1943 and decommissioned in 1951, when she was sold to Greece.', 'Decommissioned 17 June 1946 ... Sold to Greece, 15 January 1951'),
  // Contradictions: a short version against its own full report
  { kind: 'versions', id: 'T18', truth: 'true', report: 'Rome to Rome', what: 'short agrees with full', short: 'Joseph Mullooly began uncovering the buried churches under San Clemente in 1857.', full: 'Beneath the present basilica lie a 4th-century church and a 1st-century Roman house. Joseph Mullooly, the Irish Dominican prior, began excavating in 1857 and brought these layers to light over the following decade.' },
  { kind: 'versions', id: 'F18', truth: 'false', report: 'Rome to Rome', what: 'contradiction (date)', short: 'Joseph Mullooly began uncovering the buried churches under San Clemente in 1907.', full: 'Beneath the present basilica lie a 4th-century church and a 1st-century Roman house. Joseph Mullooly, the Irish Dominican prior, began excavating in 1857 and brought these layers to light over the following decade.' },
  { kind: 'versions', id: 'T19', truth: 'true', report: 'Shroud of Turin', what: 'short agrees with full', short: 'Three independent laboratories dated the cloth to the Middle Ages.', full: 'In 1988 samples from one corner of the shroud were tested by three independent laboratories, at Oxford, the University of Arizona and the Swiss Federal Institute of Technology. They dated the linen to between 1260 and 1390.' },
  { kind: 'versions', id: 'F19', truth: 'false', report: 'Shroud of Turin', what: 'contradiction (number)', short: 'Two independent laboratories dated the cloth to the Middle Ages.', full: 'In 1988 samples from one corner of the shroud were tested by three independent laboratories, at Oxford, the University of Arizona and the Swiss Federal Institute of Technology. They dated the linen to between 1260 and 1390.' },
  { kind: 'versions', id: 'T20', truth: 'true', report: 'MKUltra', what: 'short agrees with full', short: 'CIA money reached Cameron\'s Montreal lab from 1957.', full: 'Cameron\'s depatterning work at the Allan Memorial Institute began in the early 1950s with hospital funds. In January 1957 the CIA began paying for it as Subproject 68, through a front organisation.' },
  { kind: 'versions', id: 'F20', truth: 'false', report: 'MKUltra', what: 'contradiction (date)', short: 'The CIA paid for Cameron\'s Montreal experiments from the start, in the early 1950s.', full: 'Cameron\'s depatterning work at the Allan Memorial Institute began in the early 1950s with hospital funds. In January 1957 the CIA began paying for it as Subproject 68, through a front organisation.' },
];

interface Result { id: string; truth: string; report: string; what: string; claim: string; blocked: boolean; verdict: string; reason: string }

async function run(c: Case): Promise<Result> {
  try {
    if (c.kind === 'versions') {
      const r = await checkVersions(askOpenAI, [{ id: 'short', label: 'Intro', text: c.short }], c.full);
      const hit = r.conflicts.filter((x) => x.verified);
      return { id: c.id, truth: c.truth, report: c.report, what: c.what, claim: c.short, blocked: r.status !== 'checked' || hit.length > 0,
        verdict: r.status !== 'checked' ? 'unsure' : hit.length ? 'contradiction' : 'no contradiction', reason: hit[0]?.reason ?? (r.conflicts[0] ? `unverified quote: ${r.conflicts[0].reason}` : '') };
    }
    const st = await fetchSource(c.url);
    if (!st.text) return { id: c.id, truth: c.truth, report: c.report, what: c.what, claim: c.claim, blocked: true, verdict: 'source unreadable', reason: st.why_unreadable ?? '' };
    const res = await checkSupport(askOpenAI, { n: 1, title: c.title }, `${st.title}\n${st.text.slice(0, 1500)}`,
      [{ id: '1', claim: c.claim, passages: selectPassages(st.text, c.claim).map((p) => p.text) }], st.text);
    const v = res.claims[0];
    return { id: c.id, truth: c.truth, report: c.report, what: c.what, claim: c.claim, blocked: v.verdict !== 'supported' || res.identity !== 'match',
      verdict: `${v.verdict}${res.identity !== 'match' ? ` (link: ${res.identity})` : ''}`, reason: v.reason };
  } catch (e) {
    return { id: c.id, truth: c.truth, report: c.report, what: c.what, claim: c.kind === 'versions' ? c.short : c.claim, blocked: true, verdict: 'could not run', reason: (e as Error).message };
  }
}

const results: Result[] = [];
for (let i = 0; i < CASES.length; i += 6) results.push(...await Promise.all(CASES.slice(i, i + 6).map(run)));
const falses = results.filter((r) => r.truth === 'false'), trues = results.filter((r) => r.truth === 'true');
const caught = falses.filter((r) => r.blocked), missed = falses.filter((r) => !r.blocked), wrongBlocks = trues.filter((r) => r.blocked);
console.log(`checker ${CHECKER_MODEL}, ${usage.calls} live calls, ${usage.input_tokens} in / ${usage.output_tokens} out tokens`);
console.log(`false claims caught: ${caught.length}/${falses.length}`);
console.log(`true claims blocked: ${wrongBlocks.length}/${trues.length}`);
for (const r of [...missed, ...wrongBlocks]) console.log(`MISS ${r.id} [${r.report}, ${r.what}] ${r.verdict}: ${r.claim}\n     checker: ${r.reason}`);
for (const r of results) console.log(`${r.id} ${r.blocked ? 'BLOCK' : 'pass '} ${r.verdict}`);
mkdirSync('.gate/checker-live', { recursive: true });
writeFileSync(`.gate/checker-live/${new Date().toISOString().replace(/[:.]/g, '')}.json`, JSON.stringify({ model: CHECKER_MODEL, usage, results }, null, 1));
