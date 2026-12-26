import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ADMIN_EMAILS } from './auth';

// Mike, 26 Dec: mike@xfuel.ai has no account, so anyone who registered it would have been an admin.
describe('admin list', () => {
  it('is only the account that exists', () => {
    expect([...ADMIN_EMAILS]).toEqual(['mikeburnsinnovate@gmail.com']);
  });
  it('the request guard uses the same list', () => {
    expect(readFileSync('src/proxy.ts', 'utf8')).toMatch(/const ADMIN_EMAILS = new Set\(\['mikeburnsinnovate@gmail\.com'\]\);/);
  });
  it('no source file lists the unused address as an admin', () => {
    for (const f of ['src/proxy.ts', 'src/lib/auth.ts', 'supabase/migrations/017_release_gate.sql']) expect(readFileSync(f, 'utf8')).not.toContain('mike@xfuel.ai');
  });
});
