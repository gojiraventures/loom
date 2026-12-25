/**
 * Writes the content file that ships approved reader plans, and its undo file.
 * Nothing here touches the database: Mike reads the files and runs them.
 *
 *   npx tsx scripts/gate/write-ship-sql.mts <out-dir> <approved_by> <gate_run>
 *
 * The content file, in one transaction:
 *   1. creates report_reader_plans (migration 015) if missing,
 *   2. backs up each report's current row and any plan it already has,
 *   3. backs up, then returns to draft, the unposted social pieces that repeat a removed claim,
 *   4. writes one plan per report,
 *   5. checks that the content freeze and the other switches are still on.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [outDir, approvedBy, gateRun, round = 'r5'] = process.argv.slice(2);
if (!outDir || !approvedBy || !gateRun) throw new Error('usage: write-ship-sql.mts <out-dir> <approved_by> <gate_run> [round label, e.g. r7]');

const plans = JSON.parse(readFileSync('.gate/hides-preview.json', 'utf8')) as Record<string, {
  hides: unknown[]; edits: unknown[]; hide_entities: string[]; hide_audio: boolean;
  sweep: { page_hits: unknown[]; hold_social: { id: string }[] };
}>;
const extras = JSON.parse(readFileSync('.gate/extras.json', 'utf8')) as { dossiers: { id: string; slug: string }[] };
const TAG = `${round}_` + new Date().toISOString().slice(0, 10).replace(/-/g, '');
// A shipped file is the record of what ran; never overwrite one.
if (existsSync(join(outDir, `${TAG}-content.sql`))) throw new Error(`${TAG}-content.sql already exists; use a new round label`);

// Dollar-quote with a tag that cannot occur in the payload.
const dq = (s: string) => { let t = 'p'; while (s.includes(`$${t}$`)) t += 'x'; return `$${t}$${s}$${t}$`; };
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

const rows = Object.entries(plans).map(([slug, p]) => {
  if (p.sweep.page_hits.length) throw new Error(`${slug}: removed claims still shown; fix before shipping`);
  const id = extras.dossiers.find((d) => d.slug === slug)?.id;
  if (!id) throw new Error(`${slug}: no dossier id in .gate/extras.json`);
  return { slug, id, plan: { hides: p.hides, edits: p.edits, hide_entities: p.hide_entities, hide_audio: p.hide_audio }, hold: p.sweep.hold_social.map((h) => h.id) };
});
const ids = rows.map((r) => lit(r.id)).join(', ');
const holdIds = rows.flatMap((r) => r.hold).map(lit).join(', ');

const content = `-- ${round} content file: reader plans for ${rows.map((r) => r.slug).join(', ')}.
-- Written ${new Date().toISOString()} from .gate/hides-preview.json. Gate run: ${gateRun}.
-- DO NOT RUN until Mike says go. Undo: ${TAG}-undo.sql (same folder).
-- The stored reports are not changed. The content freeze and the other switches stay on.

begin;

${readFileSync('supabase/migrations/015_report_reader_plans.sql', 'utf8').replace(/^--.*$/gm, '').trim()}

-- 1. Backups (restore source for the undo file)
insert into public.phase0_backup_20261223 (kind, ref, snapshot)
select '${TAG}_dossier', d.id::text, to_jsonb(d) from public.topic_dossiers d where d.id in (${ids});
insert into public.phase0_backup_20261223 (kind, ref, snapshot)
select '${TAG}_prior_plan', p.dossier_id::text, to_jsonb(p) from public.report_reader_plans p where p.dossier_id in (${ids});
${holdIds ? `insert into public.phase0_backup_20261223 (kind, ref, snapshot)
select '${TAG}_social', s.id::text, to_jsonb(s) from public.social_content_pieces s where s.id in (${holdIds});

-- 2. Social copy written from the old text goes back to draft until rewritten (posting is paused anyway)
update public.social_content_pieces set status = 'draft' where id in (${holdIds}) and status <> 'published';
` : ''}
-- 3. Reader plans
${rows.map((r) => `insert into public.report_reader_plans (dossier_id, plan, approved_by, gate_run, note)
values (${lit(r.id)}, ${dq(JSON.stringify(r.plan))}::jsonb, ${lit(approvedBy)}, ${lit(gateRun)}, ${lit(r.slug)})
on conflict (dossier_id) do update set plan = excluded.plan, approved_by = excluded.approved_by, approved_at = now(), gate_run = excluded.gate_run, note = excluded.note;`).join('\n')}

-- 4. Checks: abort everything if any of these fail
do $$
begin
  if (select count(*) from public.report_reader_plans where dossier_id in (${ids})) <> ${rows.length} then raise exception 'expected ${rows.length} plans'; end if;
  if exists (select 1 from public.ops_switches where key in ('content_freeze','research_queue_paused','social_posting_paused','image_jobs_paused') and not enabled) then raise exception 'a switch is off'; end if;
  if (select count(*) from public.ops_switches where key in ('content_freeze','research_queue_paused','social_posting_paused','image_jobs_paused')) <> 4 then raise exception 'switch missing'; end if;
end $$;

commit;

select note as report, jsonb_array_length(plan->'hides') as hides, jsonb_array_length(plan->'edits') as repairs, plan->'hide_audio' as audio_hidden from public.report_reader_plans where dossier_id in (${ids}) order by note;
`;

const undo = `-- Undo for the ${round} content file (${TAG}). Restores exactly what was there before.
-- The stored reports were never changed, so there is nothing to restore for them.

begin;

-- Plans: remove the new ones, then put back any plan that existed before.
delete from public.report_reader_plans where dossier_id in (${ids});
insert into public.report_reader_plans
select (jsonb_populate_record(null::public.report_reader_plans, b.snapshot)).*
from public.phase0_backup_20261223 b where b.kind = '${TAG}_prior_plan';
${holdIds ? `
-- Social pieces: back to the status they had.
update public.social_content_pieces s set status = b.snapshot->>'status'
from public.phase0_backup_20261223 b where b.kind = '${TAG}_social' and b.ref = s.id::text;
` : ''}
commit;

-- The table itself can stay (empty = every page shows its stored report). To remove it too:
-- drop table public.report_reader_plans;
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `${TAG}-content.sql`), content);
writeFileSync(join(outDir, `${TAG}-undo.sql`), undo);
console.log(JSON.stringify({ content: join(outDir, `${TAG}-content.sql`), undo: join(outDir, `${TAG}-undo.sql`), plans: rows.length, social_to_draft: rows.flatMap((r) => r.hold).length, bytes: content.length }));
