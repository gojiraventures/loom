import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// Minimal copies of the real tables: only the columns the freeze looks at.
const SCHEMA = `
create table topic_dossiers (
  id serial primary key, topic text unique, title text, summary text, synthesized_output jsonb,
  overview_summary text, published boolean default false, published_at timestamptz, featured boolean default false,
  updated_at timestamptz, editorial_review jsonb, link_checked_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table people_cards (id serial primary key, full_name text, short_bio text, status text, featured boolean default false,
  updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table institution_cards (id serial primary key, name text, short_bio text, status text, featured boolean default false,
  updated_at timestamptz, last_researched_at timestamptz, pinecone_id text);
create table topic_images (id serial primary key, topic text, url text, featured boolean default false);
insert into topic_dossiers (topic, title, summary, synthesized_output, overview_summary, published) values
  ('live', 'MKUltra', 'live summary', '{"a":1}', 'old intro', true),
  ('draft', 'Draft report', 'draft summary', '{"a":1}', null, false);
insert into people_cards (full_name, short_bio, status) values
  ('Klaus Schmidt', 'German archaeologist', 'published'), ('Draft Person', 'bio', 'needs_review');
insert into institution_cards (name, short_bio, status) values ('CIA', 'agency', 'published');
insert into topic_images (topic, url) values ('live', 'a.jpg'), ('draft', 'b.jpg');
`;

let db: PGlite;
const MIGRATION = readFileSync(join(__dirname, '014_content_freeze.sql'), 'utf8');

async function attempt(sql: string): Promise<string> {
  try {
    await db.exec(`begin; ${sql}; rollback;`);
    return 'allowed';
  } catch (e) {
    await db.exec('rollback').catch(() => null);
    return 'blocked: ' + (e as Error).message;
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(SCHEMA);
  await db.exec(MIGRATION);
});

describe('content freeze (014)', () => {
  it.each([
    ['rewrite the intro of a published report', `update topic_dossiers set overview_summary = 'new' where topic = 'live'`],
    ['change the body of a published report', `update topic_dossiers set synthesized_output = '{"a":2}' where topic = 'live'`],
    ['publish a draft report', `update topic_dossiers set published = true where topic = 'draft'`],
    ['insert an already-published report', `insert into topic_dossiers (topic, title, published) values ('x', 'X', true)`],
    ['delete a published report', `delete from topic_dossiers where topic = 'live'`],
    ['unpublish and edit in one go', `update topic_dossiers set published = false, title = 'Changed' where topic = 'live'`],
    ['feature a published report', `update topic_dossiers set featured = true where topic = 'live'`],
    ['edit a published profile bio (the Klaus Schmidt case)', `update people_cards set short_bio = 'German economist' where full_name = 'Klaus Schmidt'`],
    ['republish a profile', `update people_cards set status = 'published' where full_name = 'Draft Person'`],
    ['edit a published institution', `update institution_cards set short_bio = 'x' where name = 'CIA'`],
    ['add an image to a published report', `insert into topic_images (topic, url) values ('live', 'c.jpg')`],
    ['swap the hero of a published report', `update topic_images set featured = true where topic = 'live'`],
    ['move a draft image onto a published report', `update topic_images set topic = 'live' where topic = 'draft'`],
    ['truncate reports', `truncate topic_dossiers`],
  ])('blocks: %s', async (_name, sql) => {
    expect(await attempt(sql)).toMatch(/^blocked: Content freeze is on/);
  });

  it.each([
    ['link-check bookkeeping on a published report', `update topic_dossiers set link_checked_at = now(), updated_at = now() where topic = 'live'`],
    ['QA flags on a published report', `update topic_dossiers set editorial_review = '{"flags":[]}' where topic = 'live'`],
    ['take a report down', `update topic_dossiers set published = false, published_at = null, updated_at = now() where topic = 'live'`],
    ['take a profile down', `update people_cards set status = 'needs_review', updated_at = now() where full_name = 'Klaus Schmidt'`],
    ['edit a draft report', `update topic_dossiers set summary = 'better', overview_summary = 'x' where topic = 'draft'`],
    ['create a draft report', `insert into topic_dossiers (topic, title) values ('new', 'New')`],
    ['edit a draft profile', `update people_cards set short_bio = 'x' where full_name = 'Draft Person'`],
    ['change images on a draft report', `insert into topic_images (topic, url) values ('draft', 'd.jpg')`],
    ['delete a draft report', `delete from topic_dossiers where topic = 'draft'`],
  ])('allows: %s', async (_name, sql) => {
    expect(await attempt(sql)).toBe('allowed');
  });

  it('names the report and the columns in plain English', async () => {
    const r = await attempt(`update topic_dossiers set overview_summary = 'new', title = 't' where topic = 'live'`);
    expect(r).toContain('"MKUltra" is published and cannot be changed (overview_summary, title)');
  });

  it('is fail-closed: a missing switch row counts as frozen', async () => {
    const r = await attempt(`delete from ops_switches where key = 'content_freeze'; update topic_dossiers set title = 'x' where topic = 'live'`);
    expect(r).toMatch(/^blocked/);
  });

  it('lifting the switch restores normal editing', async () => {
    const r = await attempt(`update ops_switches set enabled = false where key = 'content_freeze'; update topic_dossiers set title = 'x' where topic = 'live'`);
    expect(r).toBe('allowed');
  });

  it('turns every switch on by default', async () => {
    const { rows } = await db.query<{ key: string; enabled: boolean }>('select key, enabled from ops_switches order by key');
    expect(rows).toEqual([
      { key: 'content_freeze', enabled: true },
      { key: 'image_jobs_paused', enabled: true },
      { key: 'research_queue_paused', enabled: true },
      { key: 'social_posting_paused', enabled: true },
    ]);
  });
});
