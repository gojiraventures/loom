import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs the ship content file and its undo against minimal copies of the real
// tables with the real freeze (014) on. Skipped when no content file has been
// written (.gate/ship is local, not committed).
const SHIP = join(__dirname, '../../.gate/ship');
const content = existsSync(SHIP) ? readdirSync(SHIP).filter((f) => f.endsWith('-content.sql')).sort().pop() : undefined;

const SCHEMA = (ids: string[], social: string[]) => `
create table topic_dossiers (
  id uuid primary key, topic text unique, title text, summary text, synthesized_output jsonb,
  overview_summary text, published boolean default false, published_at timestamptz, featured boolean default false,
  updated_at timestamptz, editorial_review jsonb, link_checked_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table people (id serial primary key, full_name text, short_bio text, status text, featured boolean default false,
  updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table institutions (id serial primary key, name text, short_bio text, status text, featured boolean default false,
  updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table topic_images (id serial primary key, topic text, url text, featured boolean default false);
create table phase0_backup_20261223 (id bigserial primary key, kind text, ref text, snapshot jsonb, created_at timestamptz default now());
create table social_content_pieces (id uuid primary key, topic text, status text check (status in ('draft','approved','rejected','scheduled','published')), text_content text);
${ids.map((id, i) => `insert into topic_dossiers (id, topic, title, synthesized_output, published) values ('${id}', 't${i}', 'T${i}', '{"x":${i}}', true);`).join('\n')}
${social.map((id) => `insert into social_content_pieces (id, topic, status, text_content) values ('${id}', 'global flood', 'scheduled', 'old');`).join('\n')}
insert into social_content_pieces (id, topic, status, text_content) values ('00000000-0000-0000-0000-00000000beef', 'global flood', 'scheduled', 'unrelated');
`;

describe.skipIf(!content)('ship content file (round 5)', () => {
  let db: PGlite;
  const sql = content ? readFileSync(join(SHIP, content), 'utf8') : '';
  const undo = content ? readFileSync(join(SHIP, content.replace('-content.sql', '-undo.sql')), 'utf8') : '';
  const ids = [...new Set([...sql.matchAll(/values \('([0-9a-f-]{36})', \$p/g)].map((m) => m[1]))];
  const social = [...new Set([...(sql.match(/update public\.social_content_pieces set status = 'draft' where id in \(([^)]*)\)/)?.[1] ?? '').matchAll(/'([0-9a-f-]{36})'/g)].map((m) => m[1]))];
  const q = async <T,>(s: string) => (await db.query<T>(s)).rows;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(SCHEMA(ids, social));
    await db.exec(readFileSync(join(__dirname, '014_content_freeze.sql'), 'utf8'));
    await db.exec(sql);
  });

  it('writes one plan per report and leaves the stored reports and the freeze untouched', async () => {
    expect(ids).toHaveLength(3);
    expect(await q<{ n: number }>('select count(*)::int n from public.report_reader_plans')).toEqual([{ n: 3 }]);
    expect((await q<{ x: number }>(`select (synthesized_output->>'x')::int x from topic_dossiers order by topic`)).map((r) => r.x)).toEqual([0, 1, 2]);
    expect(await q('select key from ops_switches where not enabled')).toEqual([]);
    expect(await q<{ n: number }>(`select count(*)::int n from phase0_backup_20261223 where kind like '%_dossier'`)).toEqual([{ n: 3 }]);
  });

  it('returns only the listed social pieces to draft, after backing them up', async () => {
    expect(social).toHaveLength(11);
    expect(await q<{ status: string; n: number }>(`select status, count(*)::int n from social_content_pieces group by status order by status`)).toEqual([{ status: 'draft', n: 11 }, { status: 'scheduled', n: 1 }]);
    expect(await q<{ n: number }>(`select count(*)::int n from phase0_backup_20261223 where kind like '%_social'`)).toEqual([{ n: 11 }]);
  });

  it('the undo file restores exactly what was there', async () => {
    await db.exec(undo);
    expect(await q<{ n: number }>('select count(*)::int n from public.report_reader_plans')).toEqual([{ n: 0 }]);
    expect(await q<{ status: string; n: number }>(`select status, count(*)::int n from social_content_pieces group by status`)).toEqual([{ status: 'scheduled', n: 12 }]);
    expect(await q('select key from ops_switches where not enabled')).toEqual([]);
  });

  it('aborts as a whole if a switch is off', async () => {
    const fresh = new PGlite();
    await fresh.exec(SCHEMA(ids, social));
    await fresh.exec(readFileSync(join(__dirname, '014_content_freeze.sql'), 'utf8'));
    await fresh.exec(`update ops_switches set enabled = false where key = 'image_jobs_paused'`);
    await expect(fresh.exec(sql)).rejects.toThrow(/a switch is off/);
    await fresh.exec('rollback').catch(() => null);
    expect((await fresh.query(`select to_regclass('public.report_reader_plans') r`)).rows).toEqual([{ r: null }]);
    expect((await fresh.query<{ n: number }>(`select count(*)::int n from social_content_pieces where status = 'draft'`)).rows).toEqual([{ n: 0 }]);
  });
});
