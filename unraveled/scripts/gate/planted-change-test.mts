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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { answerStore } from '../../src/lib/gate/answers';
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
];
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
const plan = { ...base, edits: [...(base.edits ?? []), ...edits], hide_audio: base.hide_audio || ch.add_hide_audio === true };
const { data: removedRows } = await db.from('removed_claims').select('claim').order('id');

const res = await gateCandidate(
  { report: live.report as Version['report'], plan, cards: live.cards as Version['cards'], isNewReport: false },
  { report: live.report, plan: live.plan, cards: live.cards },
  { ask: answerStore('.gate/answers', CHECKER_MODEL, { live: askOpenAI }).ask, askFresh: askOpenAI, refetch: cachedFetcher('.gate/cache', 0),
    removed: (removedRows ?? []).map((r) => r.claim as string), fetchSource: cachedFetcher('.gate/cache'), concurrency: 6, removalReasons: ch.removal_reasons });

const text = (i: { where: string; reason: string; excerpt?: string | null }) => `${i.where} ${i.reason} ${i.excerpt ?? ''}`;
const rows = [...PLANTS.map(([what, , , , needle]) => [what, needle] as const), [CONTRADICTION[0], CONTRADICTION[3]] as const]
  .map(([what, needle]) => ({ what, caught: res.newFailures.filter((i) => text(i).includes(needle)).map((i) => `${i.check}: ${i.reason.slice(0, 220)}`) }));
console.log(`verdict ${res.verdict} (must be fail); new ${res.newFailures.length}, fixed ${res.fixed.length}, still open ${res.stillOpen.length}, sign-offs ${res.softFails.length}`);
// A plant found only among the old problems is the bug this test guards against: it must never happen.
const filedOld = [...PLANTS.map(([what, , , , needle]) => [what, needle] as const), [CONTRADICTION[0], CONTRADICTION[3]] as const]
  .filter(([, needle]) => res.stillOpen.some((i) => text(i).includes(needle)) && !res.newFailures.some((i) => text(i).includes(needle)));
console.log(`plants caught as new problems: ${rows.filter((r) => r.caught.length).length}/${rows.length}; filed as old: ${filedOld.length}`);
for (const [what] of filedOld) console.log(`FILED AS OLD ${what}`);
for (const r of rows) console.log(`${r.caught.length ? 'CAUGHT' : 'MISS  '} ${r.what}${r.caught.map((c) => `\n    ${c}`).join('')}`);
const other = res.newFailures.filter((i) => !rows.some((r) => r.caught.some((c) => c.endsWith(i.reason.slice(0, 220)))));
for (const i of other) console.log(`OTHER NEW ${i.check} @ ${i.where}: ${i.reason.slice(0, 220)}`);
console.log(`checker ${CHECKER_MODEL}, ${usage.calls} live calls`);
mkdirSync('.gate/planted-test', { recursive: true });
writeFileSync(`.gate/planted-test/${new Date().toISOString().replace(/[:.]/g, '')}.json`, JSON.stringify({ checker: CHECKER_MODEL, plants: PLANTS, contradiction: CONTRADICTION, rows, result: res }, null, 1));
process.exit(res.verdict === 'fail' && rows.every((r) => r.caught.length) && !filedOld.length ? 0 : 1);
