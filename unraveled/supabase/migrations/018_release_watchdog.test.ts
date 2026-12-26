import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// pg_cron, pg_net and Vault are not in PGlite: stand-ins record what would be sent. The scheduling
// lines are left out here; everything the job runs is the real function from 018.
describe('018 the database watcher', () => {
  let db: PGlite;
  const q = async <T,>(s: string) => (await db.query<T>(s)).rows;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
      create table topic_dossiers (id uuid primary key, topic text, title text, synthesized_output jsonb, audio_script text,
        published boolean default false, published_at timestamptz, featured boolean default false, updated_at timestamptz,
        editorial_review jsonb, link_checked_at timestamptz, last_researched_at timestamptz, pinecone_id text);
      create table people (id uuid primary key default gen_random_uuid(), full_name text, slug text, short_bio text, status text);
      create table institutions (id uuid primary key default gen_random_uuid(), name text, slug text, short_bio text, status text);
      create table people_topics (id uuid primary key default gen_random_uuid(), person_id uuid, topic_id uuid, context text);
      create table institution_topics (id uuid primary key default gen_random_uuid(), institution_id uuid, topic_id uuid, context text);
      insert into topic_dossiers (id, topic, title, synthesized_output, published) values ('aaaaaaaa-0000-0000-0000-000000000001', 'a', 'Report A', '{}', true);
      create schema vault; create table vault.decrypted_secrets (name text, decrypted_secret text);
      create schema net; create table net.sent (url text, headers jsonb, body jsonb);
      create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.sent values (url, headers, body) returning 1 $$;`);
    for (const f of ['015_report_reader_plans.sql', '016_gate_fix_items.sql', '017_release_gate.sql']) await db.exec(readFileSync(join(__dirname, f), 'utf8'));
    const sql = readFileSync(join(__dirname, '018_release_watchdog.sql'), 'utf8').split('\n')
      .filter((l) => !/^create extension|cron\./.test(l)).join('\n');
    await db.exec(sql);
  });

  it('stays quiet when all is well', async () => {
    expect(await q(`select public.release_watch_cron() ->> 'email' e`)).toEqual([{ e: null }]);
    expect(await q('select * from net.sent')).toEqual([]);
  });

  it('without the Vault key it records that it could not email', async () => {
    await db.exec(`update watch_heartbeats set at = now() - interval '3 hours' where source = 'vercel'`);
    expect(await q(`select public.release_watch_cron() ->> 'email' e`)).toEqual([{ e: 'missing key' }]);
  });

  it('emails Mike through Resend when the Vercel watcher has stopped, or a live page was changed by hand', async () => {
    await db.exec(`insert into vault.decrypted_secrets values ('resend_api_key', 're_test_only')`);
    await db.exec(`alter table topic_dossiers disable trigger release_lock; update topic_dossiers set title = 'Changed by hand'; alter table topic_dossiers enable trigger release_lock;`);
    expect(await q(`select public.release_watch_cron() ->> 'email' e`)).toEqual([{ e: 'sent' }]);
    const [m] = await q<{ url: string; body: { to: string; subject: string; text: string } }>('select url, body from net.sent');
    expect(m.url).toBe('https://api.resend.com/emails');
    expect(m.body.to).toBe('mikeburnsinnovate@gmail.com');
    expect(m.body.subject).toBe('Unraveled Truth alert: live pages changed without your approval');
    expect(m.body.text).toMatch(/Changed by hand: live page does not match the approved version/);
    expect(m.body.text).toMatch(/Lock changed .*ALTER TABLE on public\.topic_dossiers/);
    expect(m.body.text).toMatch(/The vercel watcher has not run since/);
  });
});
