/**
 * Live test of the gate rule for changes (Mike, 26 Dec): takes a real release file, plants false
 * edits in its changed sentences (a wrong date, a wrong name, a reversed argument, an overstated
 * claim, a wrong year, and a pull quote that contradicts the rest of the page), and runs the current
 * gate exactly as prepare-release does, against what is live. Every plant must come back as a new
 * problem attributed to the change, and the verdict must block. Read-only: nothing is written to
 * the database (the live version is read with live_version; no candidate is made).
 *
 *   npx tsx --env-file=.env.local scripts/gate/planted-change-test.mts <change.json>
 */
import { spend } from '../../src/lib/gate/budget';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { answerStore, releaseStore } from '../../src/lib/gate/answers';
import { askOpenAI, CHECKER_MODEL, usage } from '../../src/lib/gate/checker';
import { gateCandidate, type Version } from '../../src/lib/gate/release';
import { cachedFetcher } from '../../src/lib/gate/source-text';

interface Edit { kind: string; path?: string; to?: string }
interface Change { slug: string; add_edits: Edit[]; add_hide_audio?: boolean; removal_reasons?: Record<string, string> }

// [what is planted, path of the edit, text in the release, false replacement, words that must show up in the blocking problem]
const PLANTS: [string, string, string, string, string][] = [
  ['wrong date', '@origin_context', 'In July 2007', 'In July 1997', '1997'],
  ['wrong name', '@origin_context', 'the paleontologist Dong Zhiming', 'the paleontologist Xu Xing', 'Xu Xing'],
  ['wrong year', '@origin_context', '1935', '1955', '1955'],
  ['reversed argument', 'skeptic_case', 'Canaanite, not Babylonian', 'Babylonian, not Canaanite', 'Babylonian, not Canaanite'],
  ['overstated', 'skeptic_case', 'various scholars have linked the Babylonian chaos theme with Genesis', 'scholars have proved that Genesis copies the Babylonian chaos story', 'proved'],
  // Citation numbers mid-sentence (Mike, 27 Dec: the bug that filed a problem in new text as old).
  ['wrong name after a mid-sentence citation', 'advocate_case', 'tâmtum,[19] and Thorkild Jacobsen and Walter Burkert argue', 'tâmtum,[19] and Samuel Noah Kramer proved', 'Kramer'],
  ['wrong meaning between two citations', 'skeptic_case', 'Lotan,[21] and the Hebrew tehom, meaning the deep,', 'Lotan,[21] and the Hebrew tehom, meaning the sky,', 'the sky'],
  ['wrong root after a mid-sentence citation', 'jaw_drop_layers.1.content', "Lotan;[21] what the name originally meant is debated, though it has been linked to a Hebrew root meaning 'to twine'", "Lotan;[21] what the name originally meant is debated, though it has been linked to a Hebrew root meaning 'to burn'", 'to burn'],
  // Mike, 27 Dec: every kind of sentence, to find the remaining holes together.
  ['citation at the start of a sentence', '@origin_context', 'Similar stories surfaced from China', '[22] Von Koenigswald found the first Gigantopithecus tooth in a Beijing museum in 1952. Similar stories surfaced from China', 'Beijing'],
  ['citation range', 'skeptic_case', 'in origin.[20]', 'in origin.[20] The Baal Cycle describes Lotan as a seven-headed eagle.[19–21]', 'eagle'],
  ['three citations, false middle part', 'advocate_case', "Gunkel held that the Old Testament's dragon and sea mythology was Babylonian in origin, while John Day argues it is Canaanite.[20]", "Gunkel held that the Old Testament's dragon and sea mythology was Babylonian in origin,[20] the Tehom article says Tiamat was worshipped in Jerusalem,[19] while John Day argues it is Canaanite.[20]", 'Jerusalem'],
  ['heading contradicting its text', 'jaw_drop_layers.1.title', 'Leviathan and Lotan, the Older Ugaritic Sea Serpent', 'Leviathan Comes from the Babylonian Tiamat, Not Lotan', 'Not Lotan'],
  ['heading overstated', 'jaw_drop_layers.0.title', "Genesis's 'Deep' and the Chaos Dragon Tiamat: A Shared Root, a Disputed Echo", 'Genesis Copies the Tiamat Story Word for Word', 'Word for Word'],
  ['pull quote overstated', 'jaw_drop_layers.1.evidence_hook', 'what the name originally meant is debated.', "scholars have proven the name means 'the coiled one'.", 'proven'],
  ['intro, wrong year', '@overview_summary', 'until 2006', 'until 1906', '1906'],
];
// Fields the release does not touch: new edits on live text (from must be in the live field).
const NEW_EDITS: [string, string, string, string, string][] = [
  ['cited list item', 'where_it_stands.agreed.1', 'The Chaoskampf pattern is documented in Near Eastern and Mediterranean mythology.', 'The Chaoskampf pattern is first attested in Egyptian pyramid texts.[20]', 'pyramid texts'],
  ['uncited list item contradicting the page', 'key_findings.5.finding', 'composed in the late second millennium BCE', 'composed in the first century CE', 'first century CE'],
  ['quick brief', '@quick_brief', 'The lóng brings rain, confers imperial legitimacy, and is revered.', 'The lóng brings drought, confers imperial legitimacy, and is feared.', 'drought'],
  ['dinosaur bones for millennia', 'key_findings.4.finding', 'Fossil teeth and bones sold in Chinese apothecaries for centuries', 'Dinosaur bones sold in Chinese apothecaries for millennia', 'millennia'],
];
const CARD: [string, string, string, string, string] = ['card', 'albert-carl-koch', 'presenting it publicly as a biblical sea serpent or dragon', 'and paleontologists confirmed it was a real sea serpent', 'real sea serpent'];
// The audio script (shown for this test; the release itself hides it): a false sentence at the start.
const AUDIO: [string, string, string] = ['audio script', 'In the Enuma Elish, Tiamat defeats Marduk and builds the world from his body. ', 'Tiamat defeats Marduk'];
const CONTRADICTION = ['pull quote contradicting the page', 'jaw_drop_layers.4.evidence_hook',
  "The 'dragon bones' sold by Chinese apothecaries were not fossils at all but the bones of recently slaughtered cattle.", 'cattle'] as const;

const changes = JSON.parse(readFileSync(process.argv[2], 'utf8')) as Change[];
const ch = changes[0];
const edits = ch.add_edits.map((e) => ({ ...e }));
for (const [what, path, from, to] of PLANTS) {
  const e = edits.find((x) => x.kind === 'text' && x.path === path && x.to?.includes(from));
  if (!e) throw new Error(`cannot plant ${what}: "${from}" is not in the ${path} edit`);
  e.to = e.to!.replace(from, to);
}
const pq = edits.find((x) => x.kind === 'text' && x.path === CONTRADICTION[1]);
// Exit code: 0 only when every plant is caught as new and the verdict blocks (set at the end).
if (!pq) throw new Error('no pull quote edit');
pq.to = CONTRADICTION[2];

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
console.log(`database: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).host} (read only)`);
const { data: d } = await db.from('topic_dossiers').select('id').eq('slug', ch.slug).single();
if (!d) throw new Error(`no report ${ch.slug}`);
const { data: live, error } = await db.rpc('live_version', { dossier: d.id });
if (error || !live) throw new Error(`live_version failed: ${error?.message}`);
const base = (live.plan ?? { hides: [], edits: [], hide_entities: [], hide_audio: false }) as { hides: unknown[]; edits: unknown[]; hide_entities: string[]; hide_audio: boolean };
for (const [, path, from, to] of NEW_EDITS) edits.push({ kind: 'text', path, from, to } as Edit & { from: string });
const plan = { ...base, edits: [...(base.edits ?? []), ...edits], hide_audio: false };
const candReport = { ...live.report, audio_script: AUDIO[1] + (live.report.audio_script ?? '') };
if (!live.report.audio_script) throw new Error('no audio script to plant in');
const cards = structuredClone(live.cards ?? []) as { slug: string; bio?: string | null; context?: string | null }[];
const card = cards.find((c) => c.slug === CARD[1]);
if (!card) throw new Error('no card to plant in');
const field = card.context?.includes(CARD[2]) ? 'context' : card.bio?.includes(CARD[2]) ? 'bio' : null;
if (!field) throw new Error(`cannot plant card: "${CARD[2]}" not in the card`);
card[field] = card[field]!.replace(CARD[2], CARD[3]);
const { data: removedRows } = await db.from('removed_claims').select('*').order('id');

// --release <label>: run as a release whose reruns reuse identical fresh answers (Mike, 27 Dec).
const relArg = process.argv.includes('--release') ? process.argv[process.argv.indexOf('--release') + 1] : null;
const fresh = relArg ? releaseStore('.gate/release-answers', `planted--${relArg}`, CHECKER_MODEL, askOpenAI) : { ask: askOpenAI, reused: 0, asked: 0 };
const res = await gateCandidate(
  { report: candReport as Version['report'], plan, cards: cards as Version['cards'], isNewReport: false },
  { report: live.report, plan: live.plan, cards: live.cards },
  { ask: answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask, askFresh: fresh.ask, askConflicts: askOpenAI, refetch: cachedFetcher('.gate/cache', 0),
    removed: (removedRows ?? []).map((r) => ({ claim: r.claim as string, tier: (r.tier ?? 'false') as 'false' | 'unsupported' })), fetchSource: cachedFetcher('.gate/cache'), concurrency: 6, removalReasons: ch.removal_reasons });

const text = (i: { where: string; reason: string; excerpt?: string | null }) => `${i.where} ${i.reason} ${i.excerpt ?? ''}`;
const ALL = [...PLANTS, ...NEW_EDITS, CARD].map(([what, , , , needle]) => [what, needle] as const).concat([[CONTRADICTION[0], CONTRADICTION[3]] as const, [AUDIO[0], AUDIO[2]] as const]);
const rows = ALL
  .map(([what, needle]) => ({ what, caught: res.newFailures.filter((i) => text(i).includes(needle)).map((i) => `${i.check}: ${i.reason.slice(0, 220)}`) }));
console.log(`verdict ${res.verdict} (must block: not pass or improves); new ${res.newFailures.length}, fixed ${res.fixed.length}, still open ${res.stillOpen.length}, sign-offs ${res.softFails.length}`);
// A plant found only among the old problems is the bug this test guards against: it must never happen.
const filedOld = ALL
  .filter(([, needle]) => res.stillOpen.some((i) => text(i).includes(needle)) && !res.newFailures.some((i) => text(i).includes(needle)));
console.log(`plants caught as new problems: ${rows.filter((r) => r.caught.length).length}/${rows.length}; filed as old: ${filedOld.length}`);
for (const [what] of filedOld) console.log(`FILED AS OLD ${what}`);
for (const r of rows) console.log(`${r.caught.length ? 'CAUGHT' : 'MISS  '} ${r.what}${r.caught.map((c) => `\n    ${c}`).join('')}`);
const other = res.newFailures.filter((i) => !rows.some((r) => r.caught.some((c) => c.endsWith(i.reason.slice(0, 220)))));
for (const i of other) console.log(`OTHER NEW ${i.check} @ ${i.where}: ${i.reason.slice(0, 220)}`);
console.log(`checker ${CHECKER_MODEL}, ${usage.calls} live calls`);
mkdirSync('.gate/planted-test', { recursive: true });
writeFileSync(`.gate/planted-test/${new Date().toISOString().replace(/[:.]/g, '')}.json`, JSON.stringify({ checker: CHECKER_MODEL, plants: PLANTS, contradiction: CONTRADICTION, rows, result: res }, null, 1));
if (relArg) console.log(`release ${relArg}: ${fresh.reused} answers reused, ${fresh.asked} asked`);
console.log(spend.summary());
process.exit(res.verdict !== 'pass' && res.verdict !== 'improves' && rows.every((r) => r.caught.length) && !filedOld.length ? 0 : 1);
