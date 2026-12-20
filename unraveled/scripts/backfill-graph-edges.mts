/**
 * Backfill knowledge-graph relationship edges for already-published articles.
 *
 * This is the CHEAP pass: it re-reads findings we already paid for and proposes
 * edges between the entities already linked to each dossier. It does NOT re-run
 * research — no agents, no debate, no synthesis. One model call per article.
 *
 *   npx tsx --env-file=.env.local scripts/backfill-graph-edges.mts                    (dry run)
 *   npx tsx --env-file=.env.local scripts/backfill-graph-edges.mts --apply            (writes)
 *   npx tsx --env-file=.env.local scripts/backfill-graph-edges.mts --apply --reset    (repopulate)
 *
 * Dry run is read-only: it reports which articles are eligible and what it
 * would process, makes no model calls, and writes nothing. --apply runs the
 * relationship extractor against the production database with the service-role
 * key. Edges land as proposals or auto-approved per the locked policy; it never
 * overwrites an edge that already exists.
 *
 * --reset (requires --apply) first DELETES every pipeline-generated edge
 * (proposed_by is not null) across the three edge tables, then repopulates from
 * scratch. Hand-authored edges (proposed_by null) are left untouched. Use this
 * after an extractor change so the improved pass can rewrite edges that already
 * exist — a plain --apply skips anything already in the table.
 */
import { createServerSupabaseClient } from '../src/lib/supabase';
import { getFindingsBySession } from '../src/lib/research/storage/findings';
import { extractAndQueueRelationships } from '../src/lib/research/relationship-extractor';

const APPLY = process.argv.includes('--apply');
const RESET = process.argv.includes('--reset');
const sb = createServerSupabaseClient();
const log = (topic: string, msg: string) =>
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${topic.slice(0, 36).padEnd(36)} ${msg}`);

async function main() {
  console.log(APPLY ? '=== APPLY: writing edges to production ===' : '=== DRY RUN: read-only, no model calls, no writes ===');

  if (RESET) {
    if (!APPLY) throw new Error('--reset requires --apply (it deletes rows).');
    console.log('--- RESET: deleting pipeline-generated edges (proposed_by not null) ---');
    for (const t of ['people_relationships', 'institution_relationships', 'people_institutions']) {
      const { count, error: delErr } = await sb.from(t).delete({ count: 'exact' }).not('proposed_by', 'is', null);
      if (delErr) throw new Error(`reset ${t}: ${delErr.message}`);
      console.log(`    ${t}: deleted ${count ?? 0}`);
    }
  }

  const { data: dossiers, error } = await sb
    .from('topic_dossiers')
    .select('id, topic')
    .eq('published', true)
    .order('published_at', { ascending: true });
  if (error) throw new Error(`load dossiers: ${error.message}`);

  const totals = { dossiers: 0, eligible: 0, noSession: 0, proposed: 0, auto: 0, queued: 0, skipped: 0, errors: 0 };

  for (const d of (dossiers ?? []) as { id: string; topic: string }[]) {
    totals.dossiers++;

    // Latest complete research session for this topic that actually has findings.
    const { data: sessions } = await sb
      .from('research_sessions')
      .select('id, created_at')
      .eq('topic', d.topic)
      .eq('status', 'complete')
      .order('created_at', { ascending: false });

    let sessionId: string | null = null;
    let findings: Awaited<ReturnType<typeof getFindingsBySession>> = [];
    for (const s of (sessions ?? []) as { id: string }[]) {
      const f = await getFindingsBySession(s.id);
      if (f.length > 0) { sessionId = s.id; findings = f; break; }
    }
    if (!sessionId) { totals.noSession++; log(d.topic, 'no complete session with findings — skip'); continue; }

    // Entities already linked to this dossier.
    const { data: ppl } = await sb.from('people_topics').select('people(full_name)').eq('topic_id', d.id);
    const { data: inst } = await sb.from('institution_topics').select('institutions(name)').eq('topic_id', d.id);
    const names = [
      ...((ppl ?? []) as { people?: { full_name?: string } }[]).map((r) => r.people?.full_name),
      ...((inst ?? []) as { institutions?: { name?: string } }[]).map((r) => r.institutions?.name),
    ].filter((n): n is string => Boolean(n));

    if (names.length < 2) { log(d.topic, `only ${names.length} entity — skip`); continue; }
    totals.eligible++;

    if (!APPLY) {
      log(d.topic, `DRY: ${names.length} entities, ${findings.length} findings, session ${sessionId.slice(0, 8)}`);
      continue;
    }

    const r = await extractAndQueueRelationships(sessionId, d.topic, names, findings);
    totals.proposed += r.proposed; totals.auto += r.auto_approved; totals.queued += r.queued;
    totals.skipped += r.skipped; totals.errors += r.errors.length;
    log(d.topic, `+${r.proposed} edges (${r.auto_approved} auto, ${r.queued} queued), ${r.skipped} skipped${r.errors.length ? `, ${r.errors.length} errors` : ''}`);
    for (const e of r.errors) log(d.topic, `  ! ${e}`);
  }

  console.log('\n=== Summary ===');
  console.log(`Published dossiers:        ${totals.dossiers}`);
  console.log(`Eligible (>=2 entities):   ${totals.eligible}`);
  console.log(`Skipped (no session):      ${totals.noSession}`);
  if (APPLY) {
    console.log(`Edges proposed:            ${totals.proposed}`);
    console.log(`  auto-approved:           ${totals.auto}`);
    console.log(`  queued for review:       ${totals.queued}`);
    console.log(`Skipped (already existed): ${totals.skipped}`);
    console.log(`Errors:                    ${totals.errors}`);
  } else {
    console.log(`\nWould make ~${totals.eligible} model calls (one per eligible article). Re-run with --apply to write.`);
  }
}

main().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
