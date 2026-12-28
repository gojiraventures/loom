import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import type { AskModel } from '../../src/lib/gate/checker';
import { gateCandidate, type SoftFail, type Version } from '../../src/lib/gate/release';
import { clean } from '../../src/lib/gate/test-report';
import { composeAlert, type TickResult } from '../../src/lib/gate/watch';
import { decide, withCode, type DecisionClient } from '../../src/app/admin/releases/decide';

/**
 * End-to-end test of the release gate (Mike, 26 Dec): the real migrations 014-017 on a copy of the
 * real tables, the real gate run (code checks + the independent checker's removed-claims check on
 * every field, card and audio script) and the real roles: Mike's login, a logged-in stranger, the
 * service key every job, script and Muse uses, and the database owner.
 *
 * The checker's answers on the three risky texts are its real answers, recorded 26 Dec
 * (fixtures/removed-claims-reworded.json). Texts it was never asked about are answered "repeats
 * nothing"; the code checks still run on them for real.
 */
const MIKE_ID = '3a5743a4-d434-4507-b07e-76adc69a6d9b';
const MIKE = JSON.stringify({ role: 'authenticated', sub: MIKE_ID, email: 'mikeburnsinnovate@gmail.com', aal: 'aal2' });
const MIKE_ONE_STEP = JSON.stringify({ role: 'authenticated', sub: MIKE_ID, email: 'mikeburnsinnovate@gmail.com', aal: 'aal1' });
const STRANGER_AS_XFUEL = JSON.stringify({ role: 'authenticated', sub: '11111111-1111-1111-1111-111111111111', email: 'mike@xfuel.ai' });
const STRANGER_AS_MIKE = JSON.stringify({ role: 'authenticated', sub: '22222222-2222-2222-2222-222222222222', email: 'mikeburnsinnovate@gmail.com' });
const JOB = JSON.stringify({ role: 'service_role' });

const A = 'aaaaaaaa-0000-0000-0000-000000000001'; // live report with two known problems
const B = 'bbbbbbbb-0000-0000-0000-000000000002'; // new report, not published
const C = 'cccccccc-0000-0000-0000-000000000003'; // new report, not published

const fx = JSON.parse(readFileSync(join(__dirname, '../../src/lib/gate/fixtures/removed-claims-reworded.json'), 'utf8')) as {
  removed: string[]; items: { id: string; label: string; text: string }[]; answers: { system: string; user: string; reply: string }[];
};
const T1 = fx.items[0].text; // "Sub-Saharan Africa largely lacks flood myths", reworded
const T3 = fx.items[2].text; // the Nunn card: "line up precisely with today's bathymetric charts"
const recorded = new Map<string, unknown[]>();
for (const r of (JSON.parse(fx.answers[0].reply) as { items: { id: string; restates: unknown[] }[] }).items) {
  recorded.set(fx.items.find((i) => i.id === r.id)!.text, r.restates);
}
const replay: AskModel = async (system, user) => {
  if (system !== fx.answers[0].system) throw new Error('the checker question changed since its answers were recorded');
  if (!user.startsWith(`REMOVED CLAIMS:\n${fx.removed.map((r, i) => `${i + 1}. ${r}`).join('\n')}\n`)) throw new Error('removed list differs from the recording');
  const blocks = [...user.matchAll(/=== (.+?) \([^\n]*\):\n([\s\S]*?)(?=\n\n=== |$)/g)];
  return JSON.stringify({ items: blocks.map(([, id, text]) => ({ id, restates: recorded.get(text.trim()) ?? [] })) });
};
const unreachable: AskModel = async () => { throw new Error('checker unreachable (timeout)'); };

function report(id: string, topic: string, patch: (r: ReturnType<typeof clean>) => void = () => {}) {
  const r = clean();
  r.id = id; r.topic = topic; r.slug = topic; r.title = `Report ${topic}`; r.synthesized_output.title = `Report ${topic}`;
  patch(r);
  return r;
}

const SCHEMA = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
-- As on Supabase: every new table and function is open to the three API roles unless a migration revokes it.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table topic_dossiers (
  id uuid primary key, topic text unique, slug text, title text, summary text, synthesized_output jsonb, quick_brief text,
  driving_question text, overview_summary text, overview_advocate_summary text, overview_skeptic_summary text, overview_findings jsonb,
  narrative_bridge text, finding_connectors jsonb, debate_intro text, section_transitions jsonb, origin_context text,
  selected_components jsonb, audio_script text, published boolean default false, published_at timestamptz, featured boolean default false,
  updated_at timestamptz, editorial_review jsonb, link_checked_at timestamptz, last_researched_at timestamptz, pinecone_id text,
  created_at timestamptz default now());
create table people (id uuid primary key default gen_random_uuid(), full_name text, slug text unique, short_bio text, status text,
  featured boolean default false, updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table institutions (id uuid primary key default gen_random_uuid(), name text, slug text unique, short_bio text, status text,
  featured boolean default false, updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table people_topics (id uuid primary key default gen_random_uuid(), person_id uuid, topic_id uuid, role text, context text, relevance_score int);
create table institution_topics (id uuid primary key default gen_random_uuid(), institution_id uuid, topic_id uuid, role text, context text, relevance_score int);
create table topic_images (id serial primary key, topic text, url text, featured boolean default false);
`;

const COLS = ['id', 'topic', 'slug', 'title', 'synthesized_output', 'quick_brief', 'driving_question', 'overview_summary', 'overview_advocate_summary',
  'overview_skeptic_summary', 'overview_findings', 'narrative_bridge', 'finding_connectors', 'debate_intro', 'section_transitions', 'origin_context', 'selected_components'] as const;

describe('017 release gate, end to end', () => {
  let db: PGlite;
  const log: string[] = [];
  const note = (s: string) => { log.push(s); };
  let codes = 0;
  /** Runs one statement with exact login claims (for the two-step code tests). */
  async function withClaims<T = Record<string, unknown>>(claims: object, sql: string, params: unknown[] = []) {
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(claims)]);
    await db.exec('set role authenticated');
    try { return (await db.query<T>(sql, params)).rows; } finally { await db.exec('reset role'); }
  }

  /** Runs one statement as someone. Mike and strangers come in through the API as "authenticated"; jobs, scripts and Muse use the service key. */
  async function as<T = Record<string, unknown>>(who: 'mike' | 'mike_one_step' | 'stranger_xfuel' | 'stranger_mike' | 'job' | 'owner', sql: string, params: unknown[] = []) {
    // Mike's two-step code is entered fresh for each call (Mike, 27 Dec: a fresh code for every release).
    const fresh = () => JSON.stringify({ ...JSON.parse(MIKE), amr: [{ method: 'password', timestamp: 1 }, { method: 'totp', timestamp: Math.floor(Date.now() / 1000) + (++codes) }] });
    const claims = { mike: fresh(), mike_one_step: MIKE_ONE_STEP, stranger_xfuel: STRANGER_AS_XFUEL, stranger_mike: STRANGER_AS_MIKE, job: JOB, owner: '' }[who];
    const role = { mike: 'authenticated', mike_one_step: 'authenticated', stranger_xfuel: 'authenticated', stranger_mike: 'authenticated', job: 'service_role', owner: null }[who];
    await db.query(`select set_config('request.jwt.claims', $1, false)`, [claims]);
    if (role) await db.exec(`set role ${role}`);
    try { return (await db.query<T>(sql, params)).rows; } finally { await db.exec('reset role'); }
  }
  const refused = async (p: Promise<unknown>, msg: RegExp) => { await expect(p).rejects.toThrow(msg); };

  async function insertReport(r: ReturnType<typeof clean>, published: boolean, audio: string | null = null) {
    const vals = COLS.map((c) => (r as unknown as Record<string, unknown>)[c]);
    await db.query(`insert into topic_dossiers (${COLS.join(', ')}, audio_script, published) values (${COLS.map((_, i) => `$${i + 1}`).join(', ')}, $${COLS.length + 1}, $${COLS.length + 2})`,
      [...vals.map((v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : v)), audio, published]);
  }

  /** A candidate is made by a job (the service key) and frozen by the database: report, plan and cards. */
  async function candidate(dossier: string, plan: unknown, cardEdits: unknown[] = [], isNew = false) {
    const [c] = await as<{ id: string; fingerprint: string }>('job',
      `insert into release_candidates (dossier_id, is_new_report, plan, card_edits) values ($1, $2, $3, $4) returning id, fingerprint`,
      [dossier, isNew, JSON.stringify(plan), JSON.stringify(cardEdits)]);
    return c;
  }

  /** The gate run on that exact frozen version (the 26 Dec rule), recorded by the job. Live reports are compared with what is live now. */
  const noConflicts: AskModel = async (system, user) => (system.includes('A page is about to change') ? '{"status":"checked","problems":[]}' : replay(system, user));
  async function gateRun(candId: string, ask: AskModel = replay, softFails: SoftFail[] = []) {
    const [c] = await as<{ dossier_id: string; is_new_report: boolean; report: Version['report']; plan: unknown; cards: Version['cards']; fingerprint: string }>(
      'job', 'select * from release_candidates where id = $1', [candId]);
    const removed = (await as<{ claim: string }>('job', 'select claim from removed_claims order by id')).map((r) => r.claim);
    let live: Version | null = null;
    if (!c.is_new_report) {
      [live] = await as<Version>('job',
        `select reader_columns(d) report, (select plan from report_reader_plans where dossier_id = d.id) plan, live_cards(d.id) cards from topic_dossiers d where id = $1`, [c.dossier_id]);
    }
    const r = await gateCandidate({ report: c.report, plan: c.plan, cards: c.cards, isNewReport: c.is_new_report }, live,
      { ask, askFresh: ask === replay ? noConflicts : ask, removed });
    const res = { ...r, softFails: [...r.softFails, ...softFails] };
    const [g] = await as<{ id: string }>('job',
      `insert into gate_runs (candidate_id, fingerprint, verdict, fixed, new_failures, still_open, soft_fails, checker) values ($1, $2, $3, $4, $5, $6, $7, 'gpt-6.1-terra (recorded)') returning id`,
      [candId, c.fingerprint, res.verdict, JSON.stringify(res.fixed), JSON.stringify(res.newFailures), JSON.stringify(res.stillOpen), JSON.stringify(res.softFails)]);
    return { run: g.id, ...res };
  }
  const watch = () => as<{ title: string; problem: string }>('owner', 'select title, problem from release_watch()');
  const plan = (edits: unknown[] = [], hides: unknown[] = []) => ({ hides, edits, hide_entities: [], hide_audio: false });

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SCHEMA);
    await insertReport(report(A, 'alpha', (r) => {
      r.overview_skeptic_summary = 'Much of the record was lost, so the scale is uncertain. Confidence: 72%.';
      r.synthesized_output.skeptic_case = 'Much of the record was lost, so scale is uncertain.[2] This is a proven fact.';
    }), true, 'The program began in 1953. Its files were destroyed in 1973.');
    await insertReport(report(B, 'beta'), false);
    await insertReport(report(C, 'gamma'), false);
    await db.exec(`
      insert into people (full_name, slug, short_bio, status) values ('Patrick Nunn', 'patrick-nunn', 'Geographer who studies coastal change and oral tradition.', 'published');
      insert into institutions (name, slug, short_bio, status) values ('US Senate', 'us-senate', 'Upper house of the US Congress.', 'published');
      insert into people_topics (person_id, topic_id) select id, '${A}' from people;
      insert into people_topics (person_id, topic_id) select id, '${B}' from people;
      insert into institution_topics (institution_id, topic_id, context) select id, '${A}', 'hearings' from institutions;`);
    for (const f of ['014_content_freeze.sql', '015_report_reader_plans.sql', '016_gate_fix_items.sql']) await db.exec(readFileSync(join(__dirname, f), 'utf8'));
    await db.exec(`update ops_switches set enabled = false where key = 'content_freeze'`); // the gate on its own, as after the freeze is lifted
    await db.exec(readFileSync(join(__dirname, '017_release_gate.sql'), 'utf8'));
    await db.exec(readFileSync(join(__dirname, '017_release_gate.sql'), 'utf8')); // re-runnable
    await db.exec(readFileSync(join(__dirname, '019_removed_claim_tiers.sql'), 'utf8'));
    await db.exec(readFileSync(join(__dirname, '019_removed_claim_tiers.sql'), 'utf8')); // re-runnable
    await db.exec(readFileSync(join(__dirname, '020_fresh_code_per_release.sql'), 'utf8'));
    await db.exec(readFileSync(join(__dirname, '020_fresh_code_per_release.sql'), 'utf8')); // re-runnable
    await db.exec(readFileSync(join(__dirname, '021_takedown_needs_mike.sql'), 'utf8'));
    await db.exec(readFileSync(join(__dirname, '021_takedown_needs_mike.sql'), 'utf8')); // re-runnable
    await db.query(`insert into removed_claims (dossier_id, claim, why, tier) values ($1, $2, 'false', 'false'), ($1, $3, 'false', 'false')`, [A, fx.removed[0], fx.removed[1]]);
  });

  it('locks every live report as it stands; nothing is out of line at the start', async () => {
    expect(await as('owner', `select action, dossier_id from release_log where action = 'baseline'`)).toEqual([{ action: 'baseline', dossier_id: A }]);
    expect(await watch()).toEqual([]);
  });

  it('1. jobs, scripts and Muse (the service key) cannot change a live report, its plan, its cards, or publish', async () => {
    const tries: [string, string][] = [
      ['edit live text', `update topic_dossiers set overview_summary = 'new' where id = '${A}'`],
      ['edit the audio script', `update topic_dossiers set audio_script = 'new' where id = '${A}'`],
      ['delete a live report', `delete from topic_dossiers where id = '${A}'`],
      ['write a reader plan', `insert into report_reader_plans (dossier_id, plan) values ('${A}', '{}')`],
      ['edit a card shown on a live report', `update people set short_bio = 'new' where slug = 'patrick-nunn'`],
      ['add a card to a live report', `insert into institution_topics (institution_id, topic_id) select id, '${A}' from institutions`],
      ['publish a new report', `update topic_dossiers set published = true where id = '${B}'`],
    ];
    for (const [what, sql] of tries) {
      await refused(as('job', sql), /Published reports are locked/);
      note(`refused: job tries to ${what}`);
    }
    // Bookkeeping readers never see is still allowed.
    await as('job', `update topic_dossiers set link_checked_at = now() where id = '${A}'`);
    // The approval machinery is out of reach.
    await refused(as('job', `insert into release_in_progress values (txid_current())`), /permission denied/);
    await refused(as('job', `insert into release_approvals (candidate_id, gate_run_id, fingerprint, approved_by) values (gen_random_uuid(), gen_random_uuid(), 'x', 'mike')`), /permission denied/);
    await refused(as('job', `insert into release_log (action) values ('release')`), /permission denied/);
    await refused(as('job', `select set_config('request.jwt.claims', '${MIKE}', false), release_one(gen_random_uuid(), 'x')`), /permission denied/);
    await refused(as('job', `select take_down_report('${A}', 'x')`), /permission denied/);
    await refused(as('job', `insert into gate_admins values (gen_random_uuid(), 'me@x.com')`), /permission denied/);
    note('refused: job tries to approve, write the log, add an approver, or take down');
  });

  it('removed claims: every row names its tier, and jobs cannot change or delete a row (only Mike moves a claim out of "false")', async () => {
    await refused(as('job', `insert into removed_claims (claim, why) values ('x', 'y')`), /null value in column "tier"/);
    await refused(as('job', `insert into removed_claims (claim, why, tier) values ('x', 'y', 'maybe')`), /removed_claims_tier_check/);
    await refused(as('job', `update removed_claims set tier = 'unsupported'`), /permission denied/);
    await refused(as('job', `delete from removed_claims`), /permission denied/);
    expect((await as<{ tier: string }>('job', 'select tier from removed_claims order by id')).map((r) => r.tier)).toEqual(['false', 'false']);
  });

  it('2. a new report with a false card is stopped (the Nunn card, reworded)', async () => {
    const c = await candidate(B, plan(), [{ kind: 'person', slug: 'patrick-nunn', bio: T3 }], true);
    const g = await gateRun(c.id);
    expect(g.verdict).toBe('fail');
    expect(g.newFailures.map((i) => [i.check, i.path])).toContainEqual(['removed_claim', 'card:person:patrick-nunn']);
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /The gate did not pass this version \(fail\)/);
    note(`stopped: false card → gate says ${g.verdict}: ${g.newFailures.find((i) => i.check === 'removed_claim')?.reason}`);
  });

  it('3. a claim removed as false, coming back in new words, is stopped', async () => {
    const c = await candidate(A, plan([{ kind: 'text', path: 'advocate_case', from: 'The records show deliberate concealment.[2]', to: T1 }]));
    const g = await gateRun(c.id);
    expect(g.verdict).toBe('fail');
    expect(g.newFailures.map((i) => i.check)).toContain('removed_claim');
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /did not pass/);
    note(`stopped: reworded removed claim → ${g.newFailures.map((i) => i.check).join(', ')}`);
  });

  it('4. a check that cannot run is never a pass', async () => {
    const c = await candidate(A, plan([{ kind: 'text', path: '@overview_skeptic_summary', from: ' Confidence: 72%.', to: '' }]));
    const g = await gateRun(c.id, unreachable);
    expect(g.verdict).toBe('could_not_run');
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /could_not_run/);
    note('stopped: checker unreachable → could_not_run');
  });

  it('5. nobody but Mike\'s own account can approve: not a stranger using mike@xfuel.ai, not one using Mike\'s email', async () => {
    const c = await candidate(A, plan([{ kind: 'text', path: '@overview_skeptic_summary', from: ' Confidence: 72%.', to: '' }]));
    await gateRun(c.id);
    await refused(as('stranger_xfuel', `select release_one($1, 'e2e')`, [c.id]), /Only Mike/);
    await refused(as('stranger_mike', `select release_one($1, 'e2e')`, [c.id]), /Only Mike/);
    await refused(as('mike_one_step', `select release_one($1, 'e2e')`, [c.id]), /two-step login/);
    note('refused: logged-in stranger as mike@xfuel.ai, with Mike\'s email but another account, and Mike himself without two-step login');
  });

  it('6. a live report can improve in steps: one fix, nothing new, an older problem still open → released; open fix items do not block it', async () => {
    await db.exec(`insert into gate_fix_items (dossier_id, field, error) values ('${A}', 'skeptic_case', 'proven fact with no source')`);
    const c = await candidate(A, plan([{ kind: 'text', path: '@overview_skeptic_summary', from: ' Confidence: 72%.', to: '' }]));
    const g = await gateRun(c.id);
    expect(g.verdict).toBe('improves');
    expect(g.fixed.map((i) => i.check)).toEqual(['leaked_notes']);
    expect(g.stillOpen.map((i) => i.check)).toEqual(['unsourced_certainty']);
    const [r] = await as<{ release_one: string }>('mike', `select release_one($1, 'e2e')`, [c.id]);
    expect(r.release_one).toBe(c.fingerprint);
    expect(await watch()).toEqual([]);
    expect(await as('owner', `select action, actor_email from release_log order by id desc limit 1`)).toEqual([{ action: 'release', actor_email: 'mikeburnsinnovate@gmail.com' }]);
    note(`released: live report improves (fixed ${g.fixed.length}, new 0, still open ${g.stillOpen.length}) with an open fix item`);
  });

  it('7. a new report needs a full pass and no open fix items', async () => {
    const c = await candidate(C, plan(), [], true);
    const g = await gateRun(c.id);
    expect(g.verdict).toBe('pass');
    await db.exec(`insert into gate_fix_items (dossier_id, field, error) values ('${C}', 'sources.1', 'wrong year')`);
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /new report cannot be released with open fix items/);
    await db.exec(`update gate_fix_items set status = 'fixed', fixed_at = now(), fixed_note = 'year corrected' where dossier_id = '${C}'`);
    await as('mike', `select release_one($1, 'e2e')`, [c.id]);
    expect(await as('owner', `select published from topic_dossiers where id = '${C}'`)).toEqual([{ published: true }]);
    expect(await watch()).toEqual([]);
    note('released: new report with a full pass, only after its fix item was closed');
  });

  it('8. a report changed after its gate run cannot be released: text, or a card', async () => {
    const c = await candidate(B, plan(), [], true);
    expect((await gateRun(c.id)).verdict).toBe('pass');
    await as('job', `update topic_dossiers set overview_advocate_summary = 'Changed after the gate run.' where id = '${B}'`); // a draft: jobs may edit it
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /changed after the gate run/);
    const c2 = await candidate(B, plan(), [], true);
    expect((await gateRun(c2.id)).verdict).toBe('pass');
    await refused(as('job', `update people set short_bio = 'Changed.' where slug = 'patrick-nunn'`), /locked/); // also on live report A
    // A card only the draft shows can change, and that changes the version:
    await db.exec(`insert into people (full_name, slug, short_bio, status) values ('Draft Person', 'draft-person', 'Before.', 'published');
                   insert into people_topics (person_id, topic_id) select id, '${B}' from people where slug = 'draft-person'`);
    await refused(as('mike', `select release_one($1, 'e2e')`, [c2.id]), /changed after the gate run/); // the new card changed the version
    note('refused: draft text changed after the gate run; cards changed after the gate run');
  }, 30_000);

  it('8b. cards: showing a new card on a live report needs a release; taking one down is always allowed and stays in step', async () => {
    await db.exec(`insert into people (full_name, slug, short_bio, status) values ('Unshown', 'unshown', 'Not yet shown.', 'needs_review');
                   insert into people_topics (person_id, topic_id) select id, '${A}' from people where slug = 'unshown'`); // linking an unshown card changes nothing readers see
    await as('job', `update people set short_bio = 'Edited while unshown.' where slug = 'unshown'`); // readers do not see it: allowed
    await refused(as('job', `update people set status = 'published' where slug = 'unshown'`), /showing a new card/);
    expect(await watch()).toEqual([]);
    await as('job', `update people set status = 'archived' where slug = 'draft-person'`); // not on a live report: nothing to log
    await as('job', `update institutions set status = 'archived' where slug = 'us-senate'`); // on live report A: a take-down
    expect(await watch()).toEqual([]);
    expect(await as('owner', `select action, details ->> 'path' path from release_log order by id desc limit 1`)).toEqual([{ action: 'card_down', path: 'card:institution:us-senate' }]);
    // The link text a card shows on this report (its context) is locked too.
    await refused(as('job', `update people_topics set context = 'Edited by a job.' where topic_id = '${A}' and person_id = (select id from people where slug = 'patrick-nunn')`), /changing the cards shown/);
    note('cards: a hidden card cannot be shown without a release; link text is locked; unpublishing a card is a logged take-down and the check stays in step');
  });

  it('9. a candidate cannot be altered after it is made', async () => {
    const c = await candidate(B, plan(), [], true);
    await refused(as('owner', `update release_candidates set plan = '{"hides":[]}' where id = '${c.id}'`), /cannot be changed/);
  });

  it('10. sign-offs block until Mike decides: send back and cut keep it blocked, accept releases', async () => {
    const c = await candidate(B, plan(), [], true);
    const soft: SoftFail = { key: 'k1', claim: 'a bishop\'s diocese usually followed a city', source: 'Wikipedia, Diocese', url: 'https://en.wikipedia.org/wiki/Diocese', passage: '…' };
    const g = await gateRun(c.id, replay, [soft]);
    expect(g.verdict).toBe('pass');
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /sign-off/);
    await refused(as('job', `select decide_signoff($1, 'k1', 'accept')`, [g.run]), /permission denied/);
    await as('mike', `select decide_signoff($1, 'k1', 'send_back')`, [g.run]);
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /sign-off/);
    await as('mike', `select decide_signoff($1, 'k1', 'cut')`, [g.run]);
    await refused(as('mike', `select release_one($1, 'e2e')`, [c.id]), /sign-off/);
    await as('mike', `select decide_signoff($1, 'k1', 'accept')`, [g.run]);
    await as('mike', `select release_one($1, 'e2e')`, [c.id]);
    expect(await as('owner', `select decided_by, decision from release_signoffs`)).toEqual([{ decided_by: 'mikeburnsinnovate@gmail.com', decision: 'accept' }]);
    note('sign-off: send back → blocked, cut → blocked, accept (with name and date) → released');
  });

  it('11a. a change that quietly drops an approved fix is stopped (the old problem counts as new)', async () => {
    const c = await candidate(A, plan([{ kind: 'text', path: 'skeptic_case', from: ' This is a proven fact.', to: '' }]));
    const g = await gateRun(c.id);
    expect(g.verdict).toBe('fail');
    expect(g.newFailures.map((i) => i.check)).toEqual(['leaked_notes']);
    note('stopped: a change that drops the fix released in 6 brings the old problem back');
  });

  it('11. a batch releases each report at its own version, all or nothing', async () => {
    // A candidate is the whole plan: it keeps the fix released in 6 and adds one more.
    const ok = await candidate(A, plan([{ kind: 'text', path: '@overview_skeptic_summary', from: ' Confidence: 72%.', to: '' },
                                        { kind: 'text', path: 'skeptic_case', from: ' This is a proven fact.', to: '' }]));
    expect((await gateRun(ok.id)).verdict).toBe('pass');
    const bad = await candidate(B, plan([{ kind: 'text', path: 'advocate_case', from: 'The records show deliberate concealment.[2]', to: T1 }]));
    expect((await gateRun(bad.id)).verdict).toBe('fail');
    const before = await as('owner', `select count(*)::int n from release_log`);
    await refused(as('mike', `select release_batch($1, 'batch')`, [[ok.id, bad.id]]), /did not pass/);
    expect(await as('owner', `select count(*)::int n from release_log`)).toEqual(before);
    expect(await as<{ n: number }>('mike', `select release_batch($1, 'batch') n`, [[ok.id]])).toEqual([{ n: 1 }]);
    expect(await watch()).toEqual([]);
    note('batch: one failing report stops the whole batch; the passing one then releases on its own');
  });

  it('12a. nothing automatic can take a live report offline: only Mike\'s own take-down can (Mike, 28 Dec)', async () => {
    // A job, a script, Muse or the old quality check (all the service key), a stranger, and a job faking Mike's login are refused.
    await refused(as('job', `update topic_dossiers set published = false where id = '${A}'`), /only Mike/);
    await refused(as('job', `with c as (select set_config('request.jwt.claims', '${MIKE}', true) x) update topic_dossiers set published = false where id = '${A}' and exists (select 1 from c)`), /only Mike/);
    await refused(as('job', `insert into release_in_progress values (txid_current())`), /permission denied/);
    await refused(as('stranger_mike', `update topic_dossiers set published = false where id = '${A}'`), /only Mike|permission denied|row-level/);
    const [still] = await as<{ published: boolean }>('owner', `select published from topic_dossiers where id = '${A}'`);
    expect(still.published).toBe(true);
    // Bookkeeping on a live report still works.
    await as('job', `update topic_dossiers set link_checked_at = now() where id = '${A}'`);
    note('refused: a job, a job faking Mike\'s login, and a stranger try to unpublish a live report; it stays live');
  });

  it('12. take-downs are one step and logged; undo never brings back a hidden section; nothing comes back without the gate', async () => {
    // Take-downs need only Mike's normal login, so losing the two-step device never stops one.
    await as('mike_one_step', `select hide_section($1, 'skeptic_case', 'false claim')`, [A]);
    await refused(as('mike_one_step', `select undo_release($1)`, [A]), /two-step login/);
    await as('mike', `select undo_release($1)`, [A]);
    const [p] = await as<{ plan: { hides: { path: string }[] } }>('owner', `select plan from report_reader_plans where dossier_id = '${A}'`);
    expect(p.plan.hides.map((h) => h.path)).toContain('skeptic_case');
    // The audio and a single card come down the same way, and stay down through an undo.
    await as('mike_one_step', `select hide_section($1, 'audio', 'audio repeats a cut claim')`, [A]);
    await as('mike_one_step', `select hide_section($1, 'card:person:patrick-nunn', 'card overstates')`, [A]);
    const [p2] = await as<{ plan: { hide_audio: boolean; hide_entities: string[] } }>('owner', `select plan from report_reader_plans where dossier_id = '${A}'`);
    expect([p2.plan.hide_audio, p2.plan.hide_entities]).toEqual([true, ['patrick-nunn']]);
    await as('mike', `select take_down_report($1, 'test')`, [C]);
    await refused(as('job', `update topic_dossiers set published = true where id = '${C}'`), /locked/);
    expect(await watch()).toEqual([]);
    expect((await as<{ action: string }>('owner', `select action from release_log where action in ('hide_section', 'undo_release', 'take_down') order by id`)).map((r) => r.action))
      .toEqual(['hide_section', 'undo_release', 'hide_section', 'hide_section', 'take_down']);
    const [td] = await as<{ actor_email: string; details: { reason: string } }>('owner', `select actor_email, details from release_log where action = 'take_down' order by id desc limit 1`);
    expect([td.actor_email, td.details.reason]).toEqual(['mikeburnsinnovate@gmail.com', 'test']);
    note('take-downs: hide a section, undo (section stays hidden), hide the audio, hide one card, unpublish; republishing refused without the gate');
  });

  it('12b. the approval screen, press to finish: every press ends in "Done" or a clear reason, with the live login and two-step rules (Mike, 27 Dec)', async () => {
    // The browser's login as the database sees it: who, and whether two-step is confirmed in this session.
    type Who = 'mike' | 'mike_one_step' | 'stranger_xfuel' | null;
    const client = (start: Who, opts: { factor?: boolean; network?: 'down' | 'silent' } = {}) => {
      let who: Who = start;
      const net = <T,>(v: T): Promise<T> => (opts.network === 'down' ? Promise.reject(new Error('Failed to fetch'))
        : opts.network === 'silent' ? new Promise<T>(() => {}) : Promise.resolve(v));
      const c: DecisionClient & { rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }> } = {
        auth: {
          getUser: () => net({ data: { user: who ? { email: who === 'stranger_xfuel' ? 'mike@xfuel.ai' : 'mikeburnsinnovate@gmail.com' } : null } }),
          mfa: {
            getAuthenticatorAssuranceLevel: () => net({ data: { currentLevel: who === 'mike' ? 'aal2' : 'aal1' } }),
            listFactors: () => net({ data: { totp: opts.factor === false ? [] : [{ id: 'f1' }] } }),
            challengeAndVerify: ({ code }) => net(code === '246810' ? (who = 'mike', { error: null }) : { error: { message: 'Invalid TOTP code entered' } }),
          },
        },
        rpc: async (fn, args) => {
          const names = Object.keys(args);
          try { await as(who ?? 'job', `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')})`, names.map((n) => args[n])); return { error: null }; }
          catch (e) { return { error: { message: (e as Error).message } }; }
        },
      };
      return c;
    };
    // A version of A identical to what is live, passed by the gate (recorded directly: this test is about the buttons).
    const [lp] = await as<{ plan: unknown }>('owner', `select plan from report_reader_plans where dossier_id = '${A}'`);
    const c = await candidate(A, lp.plan);
    await as('owner', `insert into gate_runs (candidate_id, fingerprint, verdict, fixed, new_failures, still_open, soft_fails, checker) values ($1, $2, 'improves', '[]', '[]', '[]', '[]', 'test')`, [c.id, c.fingerprint]);
    const approve = (sb: ReturnType<typeof client>) => sb.rpc('release_one', { cand: c.id, batch_label: 'screen: test' });
    const opts = { doneText: 'Released.', twoStep: true, ms: 200 };

    // Signed out, two-step not set up, network down, no answer: each a clear reason, nothing changed.
    expect(await decide(client(null), approve, opts)).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/not signed in.*Nothing was changed/) });
    expect(await decide(client('mike_one_step', { factor: false }), approve, opts)).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/Two-step login is not set up/) });
    expect(await decide(client('mike', { network: 'down' }), approve, opts)).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/did not go through: Failed to fetch.*Nothing was changed/) });
    expect(await decide(client('mike', { network: 'silent' }), approve, opts)).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/did not answer within/) });
    // The wrong account is refused by the database, with its reason shown.
    const stranger = client('stranger_xfuel');
    expect(await decide(stranger, approve, { ...opts, twoStep: false })).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/Refused: Only Mike/) });
    // Mike without two-step in this session: asked for the code; a wrong code keeps it refused; the right one releases.
    const mike = client('mike_one_step');
    expect(await decide(mike, approve, opts)).toEqual({ kind: 'needs_code' });
    expect(await withCode(mike, '12345', approve, opts)).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/6 digits/) });
    expect(await withCode(mike, '111111', approve, opts)).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/code was not accepted/) });
    expect(await as('owner', `select count(*)::int n from release_approvals where candidate_id = $1`, [c.id])).toEqual([{ n: 0 }]);
    expect(await withCode(mike, '246810', approve, opts)).toEqual({ kind: 'done', text: 'Released.' });
    expect(await as('owner', `select count(*)::int n from release_approvals where candidate_id = $1`, [c.id])).toEqual([{ n: 1 }]);

    // "Hide": normal login only; done, and the live-page check runs; a failed check is reported.
    const hide = (sb: ReturnType<typeof client>) => sb.rpc('hide_section', { dossier: A, path: 'key_findings.0', reason: 'screen test' });
    expect(await decide(client('mike_one_step'), hide, { doneText: 'Section hidden.', twoStep: false, verify: async () => null, ms: 200 })).toEqual({ kind: 'done', text: 'Section hidden. Confirmed on the live page.' });
    expect(await decide(client('mike_one_step'), hide, { doneText: 'Section hidden.', twoStep: false, verify: async () => 'The text is still on the live page.', ms: 200 }))
      .toMatchObject({ kind: 'refused', reason: 'The text is still on the live page.' });
    expect(await decide(client('stranger_xfuel'), hide, { doneText: 'Section hidden.', twoStep: false, ms: 200 })).toMatchObject({ kind: 'refused', reason: expect.stringMatching(/^Refused: /) });
    note('approval screen: signed out, no two-step, network down, no answer, wrong account, short code, wrong code → clear reasons, nothing changed; right code → released; hide → done and checked on the live page');
  });

  it('12c. every release needs a fresh two-step code, used once (Mike, 27 Dec)', async () => {
    const [lp] = await as<{ plan: unknown }>('owner', `select plan from report_reader_plans where dossier_id = '${A}'`);
    const mk = async () => {
      const c = await candidate(A, lp.plan);
      await as('owner', `insert into gate_runs (candidate_id, fingerprint, verdict, fixed, new_failures, still_open, soft_fails, checker) values ($1, $2, 'improves', '[]', '[]', '[]', '[]', 'test')`, [c.id, c.fingerprint]);
      return c;
    };
    const now = Math.floor(Date.now() / 1000);
    const mike = (totpAt: number | null) => ({ ...JSON.parse(MIKE), amr: [{ method: 'password', timestamp: now - 3600 }, ...(totpAt == null ? [] : [{ method: 'totp', timestamp: totpAt }])] });
    const c1 = await mk();
    // Two-step confirmed (aal2) but no code in the session, or a code from 10 minutes ago: refused.
    await refused(withClaims(mike(null), `select release_one($1, 'test')`, [c1.id]), /fresh two-step code/);
    await refused(withClaims(mike(now - 600), `select release_one($1, 'test')`, [c1.id]), /fresh two-step code/);
    // A fresh code releases once; the same code cannot release a second report.
    await withClaims(mike(now - 5), `select release_one($1, 'test')`, [c1.id]);
    const c2 = await mk();
    await refused(withClaims(mike(now - 5), `select release_one($1, 'test')`, [c2.id]), /already used for another release/);
    await withClaims(mike(now - 1), `select release_one($1, 'test')`, [c2.id]);
    // Take-downs still need only the normal login, with no code.
    await as('mike_one_step', `select hide_section($1, 'key_findings.1', 'code test')`, [A]);
    note('fresh code: none or a 10-minute-old code refused; a fresh code releases once; reusing it refused; take-downs need no code');
  });

  it('13. owner access changing a live report directly: logged where possible, caught by the hourly check, alert sent', async () => {
    // (a) switching the lock off: the change to the lock is logged
    await as('owner', `alter table topic_dossiers disable trigger release_lock`);
    await as('owner', `update topic_dossiers set overview_summary = overview_summary || ' Added by hand.' where id = '${A}'`);
    await as('owner', `alter table topic_dossiers enable trigger release_lock`);
    // (b) the quiet way: no triggers fire at all, nothing is logged
    await db.exec(`set session_replication_role = replica`);
    await db.exec(`update people set short_bio = 'Edited quietly.' where slug = 'us-senate'`);
    await db.exec(`update topic_dossiers set audio_script = 'Edited quietly.' where id = '${C}'`); // taken down: not live, not reported
    await db.exec(`reset session_replication_role`);

    const [{ release_watch_tick: t }] = await as<{ release_watch_tick: TickResult }>('job', `select release_watch_tick()`);
    expect(t.mismatches.map((m) => m.title)).toEqual(['Report alpha']);
    // The two lock switches by hand are caught; before them, installing 020 (the fresh-code rule) and 021 are reported too.
    expect(t.lock_changes.map((l) => l.details.command).slice(-2)).toEqual(['ALTER TABLE', 'ALTER TABLE']);
    // Installing 021 (only Mike's take-down unpublishes, 28 Dec) replaces the lock function: reported too, as it should be.
    expect(t.lock_changes.slice(0, -2).every((l) => /gate_fresh_code|release_log_fresh_code|gate_code_uses|enforce_release_lock_dossier/.test(String(l.details.object)))).toBe(true);
    expect(t.lock_changes.some((l) => /enforce_release_lock_dossier/.test(String(l.details.object)))).toBe(true);
    expect(t.lock_off).toEqual([]);
    const alert = composeAlert(t, '26 Dec 2026, 18:00');
    expect(alert?.subject).toBe('Unraveled Truth alert: 1 live page changed without your approval');
    note(`ALERT (owner change)\nSubject: ${alert!.subject}\n\n${alert!.text}`);
  });

  it('14. the log cannot be edited; if owner access forces it, the check says the log was altered', async () => {
    await refused(as('owner', `delete from release_log where id = 1`), /add-only/);
    await db.exec(`set session_replication_role = replica`);
    await db.exec(`update release_log set actor_email = 'someone' where action = 'release' and id = (select min(id) from release_log where action = 'release')`);
    await db.exec(`reset session_replication_role`);
    const rows = await watch();
    expect(rows.map((r) => r.problem)).toContainEqual(expect.stringMatching(/^log chain broken at entry \d+$/));
    note('log: delete refused even for the owner; a forced edit is reported as a broken chain');
  });

  it('15. the emergency off switch removes the lock cleanly, is logged, and alerts every hour until it is back on', async () => {
    await db.exec(readFileSync(join(__dirname, '../sql/017_release_lock_off.sql'), 'utf8'));
    await as('job', `update topic_dossiers set link_checked_at = now(), title = 'Report alpha' where id = '${A}'`); // jobs write freely again
    await as('job', `update people set short_bio = 'Edited while off.' where slug = 'patrick-nunn'`);
    const [{ release_watch_tick: t }] = await as<{ release_watch_tick: TickResult }>('job', `select release_watch_tick()`);
    expect(t.lock_off).toEqual(['institution_topics', 'institutions', 'people', 'people_topics', 'report_reader_plans', 'topic_dossiers']);
    expect(t.lock_changes[0].details).toEqual({ how: 'emergency off switch: 017_release_lock_off.sql' });
    const alert = composeAlert(t, '26 Dec 2026, 20:00');
    expect(alert?.subject).toBe('Unraveled Truth alert: the release lock is OFF');
    note(`ALERT (emergency off switch used)\nSubject: ${alert!.subject}\n\n${alert!.text}`);
    // Approvals and take-downs still work while it is off.
    await as('mike', `select hide_section($1, 'advocate_case', 'still works with the lock off')`, [A]);
    const [{ release_watch_tick: again }] = await as<{ release_watch_tick: TickResult }>('job', `select release_watch_tick()`);
    expect(composeAlert(again, 'next hour')?.subject).toBe('Unraveled Truth alert: the release lock is OFF'); // repeats
    await db.exec(readFileSync(join(__dirname, '../sql/017_release_lock_on.sql'), 'utf8'));
    await refused(as('job', `update topic_dossiers set overview_summary = 'x' where id = '${A}'`), /locked/);
    const [{ release_watch_tick: on }] = await as<{ release_watch_tick: TickResult }>('job', `select release_watch_tick()`);
    expect(on.lock_off).toEqual([]);
    // What changed while it was off is still reported, even after a take-down on that page.
    expect(on.mismatches.map((m) => [m.title, m.problem])).toEqual(expect.arrayContaining([
      ['Report alpha', 'live page still holds changes you never approved'],
      ['Report beta', 'live page does not match the approved version']]));
    note('off switch: lock off in one step, logged, alert repeats hourly; approvals and take-downs keep working; back on refuses jobs again');

    // Full rollback: the lock is gone, jobs write freely, the record stays.
    await db.exec(readFileSync(join(__dirname, '../sql/017_release_gate_rollback.sql'), 'utf8'));
    await as('job', `update topic_dossiers set overview_summary = overview_summary where id = '${A}'`);
    await as('job', `update people set short_bio = 'After rollback.' where slug = 'patrick-nunn'`);
    expect((await as<{ n: number }>('owner', `select count(*)::int n from release_log`))[0].n).toBeGreaterThan(10);
    expect(await as('owner', `select count(*)::int n from pg_trigger where tgname = 'release_lock'`)).toEqual([{ n: 0 }]);
    note('full rollback: lock and functions removed in one step, the log and every record kept');

    const out = join(__dirname, '../../.gate/e2e');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'release-gate-e2e.txt'), log.join('\n\n') + '\n');
  });
});
