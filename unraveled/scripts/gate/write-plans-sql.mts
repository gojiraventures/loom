/**
 * Writes a content file and its undo for a batch of reader plans (any reports), plus
 * fix-list items and social posts moved back to draft. Same safety as write-ship-sql:
 * one transaction, backups first, the freeze switches checked, then the guard
 * (scripts/gate/guard-ship-sql.mts) is added on top. Never overwrites a written file.
 *
 *   npx tsx scripts/gate/write-plans-sql.mts <batch.json> <out-dir> <round label> <approved_by> <gate_run note>
 *
 * batch.json: { plans: { [slug]: { hides, edits, hide_entities, hide_audio } },
 *               fixes: [{ slug, field, error, instruction, status, fixed_note? }],
 *               social_to_draft: [uuid] }
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [batchFile, outDir, round, approvedBy, gateRun] = process.argv.slice(2);
if (!batchFile || !outDir || !round || !approvedBy || !gateRun) throw new Error('usage: write-plans-sql.mts <batch.json> <out-dir> <round> <approved_by> <gate_run note>');
const batch = JSON.parse(readFileSync(batchFile, 'utf8')) as {
  plans: Record<string, unknown>;
  fixes: { slug: string; field: string; error: string; instruction?: string; status: 'open' | 'fixed'; fixed_note?: string }[];
  social_to_draft: string[];
};
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: { id: string; slug: string }[] };
const idOf = (slug: string) => { const r = reports.find((x) => x.slug === slug); if (!r) throw new Error(`no report ${slug}`); return r.id; };
const TAG = `${round}_` + new Date().toISOString().slice(0, 10).replace(/-/g, '');
if (existsSync(join(outDir, `${TAG}-content.sql`))) throw new Error(`${TAG}-content.sql already exists; use a new round label`);

const dq = (s: string) => { let t = 'p'; while (s.includes(`$${t}$`)) t += 'x'; return `$${t}$${s}$${t}$`; };
const lit = (s: string | null | undefined) => (s == null ? 'null' : `'${s.replace(/'/g, "''")}'`);
const slugs = Object.keys(batch.plans);
const ids = slugs.map(idOf);
const idList = ids.map((i) => `'${i}'`).join(', ');
const social = batch.social_to_draft;
const socialList = social.map((i) => `'${i}'`).join(', ');
const migration = readFileSync('supabase/migrations/016_gate_fix_items.sql', 'utf8');

const content = `-- ${round} content file: reader plans for ${slugs.length} reports, ${batch.fixes.length} fix-list items, ${social.length} social posts back to draft.
-- Written ${new Date().toISOString()}. Gate run: ${gateRun}.
-- DO NOT RUN until Mike says go. Undo: ${TAG}-undo.sql (same folder).
-- The stored reports are not changed. The content freeze and the other switches stay on.

begin;

create table if not exists public.report_reader_plans (
  dossier_id uuid primary key references public.topic_dossiers(id) on delete cascade,
  plan jsonb not null,
  approved_by text not null,
  approved_at timestamptz not null default now(),
  gate_run text not null,
  note text
);

-- 0. Fix list table (migration 016)
${migration}
alter table public.gate_fix_items add column if not exists batch text;

-- 1. Backups (restore source for the undo file)
insert into public.phase0_backup_20261223 (kind, ref, snapshot)
select '${TAG}_dossier', d.id::text, to_jsonb(d) from public.topic_dossiers d where d.id in (${idList});
insert into public.phase0_backup_20261223 (kind, ref, snapshot)
select '${TAG}_prior_plan', p.dossier_id::text, to_jsonb(p) from public.report_reader_plans p where p.dossier_id in (${idList});
${social.length ? `insert into public.phase0_backup_20261223 (kind, ref, snapshot)
select '${TAG}_social', s.id::text, to_jsonb(s) from public.social_content_pieces s where s.id in (${socialList});

-- 2. Social copy that repeats removed text or shows a score goes back to draft (posting is paused anyway)
update public.social_content_pieces set status = 'draft' where id in (${socialList}) and status <> 'published';` : ''}

-- 3. Reader plans
${slugs.map((slug, i) => `insert into public.report_reader_plans (dossier_id, plan, approved_by, gate_run, note)
values ('${ids[i]}', ${dq(JSON.stringify(batch.plans[slug]))}::jsonb, ${lit(approvedBy)}, ${lit(gateRun)}, ${lit(slug)})
on conflict (dossier_id) do update set plan = excluded.plan, approved_by = excluded.approved_by, approved_at = now(), gate_run = excluded.gate_run, note = excluded.note;`).join('\n')}

-- 4. Fix list: every repair instruction found in the text, before it is hidden. Open items block the gate.
${batch.fixes.map((f) => `insert into public.gate_fix_items (dossier_id, field, error, instruction, status, fixed_at, fixed_note, batch)
values ('${idOf(f.slug)}', ${lit(f.field)}, ${lit(f.error)}, ${lit(f.instruction ?? null)}, '${f.status}', ${f.status === 'fixed' ? 'now()' : 'null'}, ${lit(f.fixed_note ?? null)}, '${TAG}');`).join('\n')}

-- 5. Checks: abort everything if any of these fail
do $$
begin
  if (select count(*) from public.report_reader_plans where dossier_id in (${idList})) <> ${ids.length} then raise exception 'expected ${ids.length} plans'; end if;
  if (select count(*) from public.gate_fix_items where batch = '${TAG}') <> ${batch.fixes.length} then raise exception 'expected ${batch.fixes.length} fix items'; end if;
  if exists (select 1 from public.ops_switches where key in ('content_freeze','research_queue_paused','social_posting_paused','image_jobs_paused') and not enabled) then raise exception 'a switch is off'; end if;
  if (select count(*) from public.ops_switches where key in ('content_freeze','research_queue_paused','social_posting_paused','image_jobs_paused')) <> 4 then raise exception 'switch missing'; end if;
end $$;

commit;

select note as report, jsonb_array_length(plan->'hides') as hides, jsonb_array_length(plan->'edits') as repairs, plan->'hide_audio' as audio_hidden from public.report_reader_plans where dossier_id in (${idList}) order by note;
`;

const undo = `-- Undo for the ${round} content file (${TAG}). Restores exactly what was there before.
-- The stored reports were never changed, so there is nothing to restore for them.
begin;
delete from public.report_reader_plans where dossier_id in (${idList});
insert into public.report_reader_plans
select (jsonb_populate_record(null::public.report_reader_plans, b.snapshot)).*
from public.phase0_backup_20261223 b where b.kind = '${TAG}_prior_plan';
${social.length ? `update public.social_content_pieces s set status = b.snapshot->>'status'
from public.phase0_backup_20261223 b where b.kind = '${TAG}_social' and b.ref = s.id::text;` : ''}
delete from public.gate_fix_items where batch = '${TAG}';
commit;
-- The gate_fix_items table can stay (empty = no open items). To remove it too:
-- drop table public.gate_fix_items;
`;

writeFileSync(join(outDir, `${TAG}-content.sql`), content);
writeFileSync(join(outDir, `${TAG}-undo.sql`), undo);
console.log(JSON.stringify({ content: join(outDir, `${TAG}-content.sql`), plans: ids.length, fixes: batch.fixes.length, social_to_draft: social.length, bytes: content.length }));
