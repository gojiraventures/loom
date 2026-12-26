/**
 * Adds a transcription guard to a content file (25 Dec): runs the file on local
 * Postgres 17 (PGlite) with the freeze migration, takes the md5 of each stored
 * plan, and writes <file>.guarded.sql with a final check that aborts the whole
 * transaction unless every plan matches byte for byte and every backup row exists.
 * Proves the guard passes on the file and aborts on a one-character change.
 *
 *   npx tsx scripts/gate/guard-ship-sql.mts .gate/ship/r7_20261225-content.sql
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const file = process.argv[2];
if (!file?.endsWith('-content.sql')) throw new Error('usage: guard-ship-sql.mts <…-content.sql>');
const sql = readFileSync(file, 'utf8');
const tag = file.split('/').pop()!.replace('-content.sql', '');
const ids = [...new Set([...sql.matchAll(/values \('([0-9a-f-]{36})', \$p/g)].map((m) => m[1]))];
const social = [...new Set([...(sql.match(/update public\.social_content_pieces set status = 'draft' where id in \(([^)]*)\)/)?.[1] ?? '').matchAll(/'([0-9a-f-]{36})'/g)].map((m) => m[1]))];
const schema = `
create table topic_dossiers (id uuid primary key, topic text unique, title text, summary text, synthesized_output jsonb, overview_summary text, published boolean default false, published_at timestamptz, featured boolean default false, updated_at timestamptz, editorial_review jsonb, link_checked_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table people (id serial primary key, full_name text, short_bio text, status text, featured boolean default false, updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table institutions (id serial primary key, name text, short_bio text, status text, featured boolean default false, updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table topic_images (id serial primary key, topic text, url text, featured boolean default false);
create table phase0_backup_20261223 (id bigserial primary key, kind text, ref text, snapshot jsonb, created_at timestamptz default now());
create table social_content_pieces (id uuid primary key, topic text, status text, text_content text);
${ids.map((id, i) => `insert into topic_dossiers (id, topic, title, synthesized_output, published) values ('${id}', 't${i}', 'T${i}', '{"x":${i}}', true);`).join('\n')}
${social.map((id) => `insert into social_content_pieces (id, topic, status, text_content) values ('${id}', 'f', 'scheduled', 'old');`).join('\n')}`;
const run = async (text: string) => {
  const db = new PGlite();
  await db.exec(schema);
  await db.exec(readFileSync('supabase/migrations/014_content_freeze.sql', 'utf8'));
  await db.exec(text);
  return db;
};
const db = await run(sql);
const md5 = (await db.query<{ id: string; h: string }>('select dossier_id::text id, md5(plan::text) h from public.report_reader_plans order by 1')).rows;
const guard = `
-- Transcription guard (checks only): each plan must match the approved file byte for byte
-- (md5 of the stored jsonb, computed by running the approved file on Postgres 17), and every backup row must exist.
do $$
begin
${md5.map((r) => `  if (select md5(plan::text) from public.report_reader_plans where dossier_id = '${r.id}') is distinct from '${r.h}' then raise exception 'plan for % does not match the approved file', '${r.id}'; end if;`).join('\n')}
  if (select count(*) from public.phase0_backup_20261223 where kind = '${tag}_dossier') <> ${ids.length} then raise exception 'dossier backups missing'; end if;
  if (select count(*) from public.phase0_backup_20261223 where kind = '${tag}_social') <> ${social.length} then raise exception 'social backups missing'; end if;
end $$;
`;
const at = sql.lastIndexOf('\ncommit;');
const guarded = sql.slice(0, at) + '\n' + guard + sql.slice(at);
await run(guarded);
// One character changed in the first path of the first plan, whatever kind of hide or edit it belongs to.
const target = sql.match(/\$p\$\{[\s\S]*?"path":"([^"]{3,})/)?.[1];
if (!target) throw new Error('no plan path to change for the self-test');
let aborted = false;
try { await run(guarded.replace(target!, target!.slice(0, -1) + (target!.endsWith('x') ? 'y' : 'x'))); } catch (e) { aborted = /does not match/.test(String(e)); }
if (!aborted) throw new Error('guard did not abort on a one-character change');
const out = file.replace('-content.sql', '-content.guarded.sql');
writeFileSync(out, guarded);
console.log(JSON.stringify({ out, plans: md5, social: social.length, passes_on_file: true, aborts_on_one_char_change: aborted }));
