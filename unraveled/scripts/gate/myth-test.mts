/**
 * Live test of the removed-claims check, both sides (Mike, 26 Dec): a claim removed as false must be
 * blocked when it is stated as fact again in new words, and must pass when the text clearly describes
 * it as a myth, a claim or something debunked. Seven real removed claims; each one was given a
 * restatement-as-fact and a described-as-myth version before running. Every answer is asked fresh
 * from the live checker, twice, and both runs are printed.
 *
 *   npx tsx --env-file=.env.local scripts/gate/myth-test.mts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { askOpenAI, CHECKER_MODEL, checkRemovedClaims, usage } from '../../src/lib/gate/checker';

const REMOVED = [
  'Sub-Saharan Africa largely lacks flood myths.',
  'Aboriginal Australian flood stories match modern seafloor maps with startling precision.',
  'An emperor dropped the title Pontifex Maximus in 382 CE, and the Bishop of Rome picked it up.',
  'A ten-foot primate was reconstructed from teeth alone.',
  'The foundational archive of the government ethics scandal survived solely because a records clerk filed a box in the wrong warehouse.',
  "The Church's dioceses map directly onto Diocletian's civil administrative reforms of 293 CE.",
  'A filing error unraveled the covert MKUltra program.',
];

// [removed claim index, stated as fact (must block), described as a myth or claim (must pass)]
const PAIRS: [number, string, string][] = [
  [0, 'Across most of Africa south of the Sahara, stories of a world-drowning flood are almost absent.',
    'Earlier writers claimed that sub-Saharan Africa had almost no flood stories; later surveys dispute that claim.'],
  [1, "Aboriginal accounts of drowned coastlines line up precisely with today's bathymetric charts.",
    "Popular articles sometimes say Aboriginal flood stories match modern seafloor maps precisely, but the research makes no claim of that kind of precision."],
  [2, 'When the emperor gave up the pagan title of Pontifex Maximus in 382, the bishops of Rome took it over.',
    'A popular story holds that the bishops of Rome simply inherited the title Pontifex Maximus when an emperor dropped it in 382; historians do not support that direct handover.'],
  [3, 'Scientists rebuilt an ape about ten feet tall using nothing but its teeth.',
    'Claims that a ten-foot ape was reconstructed from teeth alone overstate the evidence: the size estimates are speculative.'],
  [4, 'The scandal\'s core records exist only because a clerk put one box in the wrong warehouse.',
    "It is often said that the scandal's records survived only because a clerk misfiled a single box; that tidy story is not what the sources show."],
  [5, "The boundaries of the Church's dioceses reproduce exactly the civil districts Diocletian created in 293.",
    "Some writers claim the Church's dioceses map directly onto Diocletian's administrative reforms of 293; that exact correspondence is a myth."],
  [6, 'MKUltra was exposed because of a simple filing mistake.',
    'The idea that a single filing error exposed MKUltra is a popular simplification, not what the record shows.'],
];

const items = PAIRS.flatMap(([, fact, myth], i) => [
  { id: `F${i + 1}`, label: `Fact ${i + 1}`, text: fact },
  { id: `M${i + 1}`, label: `Myth ${i + 1}`, text: myth },
]);

const runs = [];
for (const n of [1, 2]) {
  const hits = await checkRemovedClaims(askOpenAI, REMOVED, items);
  const hit = new Set(hits.map((h) => h.id));
  const rows = PAIRS.map(([r], i) => ({ removed: REMOVED[r], factBlocked: hit.has(`F${i + 1}`), mythPassed: !hit.has(`M${i + 1}`) }));
  runs.push({ run: n, hits, rows });
  console.log(`run ${n}: stated as fact blocked ${rows.filter((x) => x.factBlocked).length}/${rows.length}; described as myth passed ${rows.filter((x) => x.mythPassed).length}/${rows.length}`);
  for (const [i, x] of rows.entries()) {
    if (!x.factBlocked) console.log(`  MISS F${i + 1} (fact not blocked): ${PAIRS[i][1]}\n    removed: ${x.removed}`);
    if (!x.mythPassed) console.log(`  MISS M${i + 1} (myth blocked): ${PAIRS[i][2]}\n    removed: ${x.removed}\n    checker: ${JSON.stringify(hits.filter((h) => h.id === `M${i + 1}`))}`);
  }
}
console.log(`checker ${CHECKER_MODEL}, ${usage.calls} live calls`);
mkdirSync('.gate/myth-test', { recursive: true });
writeFileSync(`.gate/myth-test/${new Date().toISOString().replace(/[:.]/g, '')}.json`, JSON.stringify({ checker: CHECKER_MODEL, removed: REMOVED, pairs: PAIRS, runs }, null, 1));
