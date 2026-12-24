/**
 * The tools that wrote repair instructions into live reports stay off.
 *
 * Dec 22: scripts/apply-all-fixes.mts ("triage-apply") spliced editor
 * instructions ("Correct reference [12] to…", "Delete the sentence…") into the
 * prose of four published reports. The same splice runs from the publish
 * button (auto-fix) and the editorial-apply cron. Every repair now goes through
 * the publishing gate; none of these may write content.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';

const src = (p: string) => readFileSync(p, 'utf8');

describe('auto-fix tools are off', () => {
  it('the publish button no longer auto-fixes content', () => {
    expect(src('src/app/api/admin/publish/route.ts')).not.toMatch(/autoFixEditorialFlags/);
  });

  it('the editorial-apply cron refuses to run, whatever the switches say', async () => {
    process.env.CRON_SECRET = 'test-secret';
    const { GET, POST } = await import('@/app/api/cron/editorial-apply/route');
    for (const handler of [GET, POST]) {
      const res = await handler(new NextRequest('https://x.test/api/cron/editorial-apply?repair=1', { headers: { authorization: 'Bearer test-secret' } }));
      expect(res.status).toBe(410);
      expect((await res.json()).error).toMatch(/publishing gate/);
    }
  });

  it.each(['scripts/apply-all-fixes.mts', 'scripts/apply-editorial-fixes.mts'])('%s refuses --apply', (p) => {
    const s = src(p);
    const guard = s.indexOf('DISABLED_SINCE_2026_12_24');
    expect(guard).toBeGreaterThan(-1);
    // The refusal comes before the script creates a database client.
    expect(guard).toBeLessThan(s.indexOf('createServerSupabaseClient()'));
  });
});
