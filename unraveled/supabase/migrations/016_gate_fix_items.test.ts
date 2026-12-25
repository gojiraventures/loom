import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

// 25 Dec (Mike): repair instructions found in reports are saved here; an open item blocks the gate.
describe('016 gate_fix_items', () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create table topic_dossiers (id uuid primary key); insert into topic_dossiers values ('00000000-0000-0000-0000-000000000001');`);
    await db.exec(readFileSync(join(__dirname, '016_gate_fix_items.sql'), 'utf8'));
    await db.exec(readFileSync(join(__dirname, '016_gate_fix_items.sql'), 'utf8')); // re-runnable
  });
  it('records an open item', async () => {
    await db.exec(`insert into public.gate_fix_items (dossier_id, field, error) values ('00000000-0000-0000-0000-000000000001', 'sources.12', 'wrong title')`);
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.gate_fix_items where status = 'open'`)).rows[0].n).toBe(1);
  });
  it('cannot be marked fixed without a date and a note', async () => {
    await expect(db.exec(`update public.gate_fix_items set status = 'fixed'`)).rejects.toThrow(/fixed_needs_note/);
    await db.exec(`update public.gate_fix_items set status = 'fixed', fixed_at = now(), fixed_note = 'title corrected in plan r11'`);
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.gate_fix_items where status = 'open'`)).rows[0].n).toBe(0);
  });
});
