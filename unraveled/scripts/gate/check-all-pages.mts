/**
 * Read-only health check of every published report, short and full view, on a
 * running site (Mike, 25 Dec: "load all 39 reports ... confirm none has errors,
 * empty sections, or headings with nothing under them").
 *
 *   npx tsx --env-file=.env.local scripts/gate/check-all-pages.mts http://localhost:3100
 *   npx tsx --env-file=.env.local scripts/gate/check-all-pages.mts https://unraveledtruth.com
 *
 * For each page: HTTP 200, plus the rules in src/lib/gate/page-health.ts.
 * Exits 1 on any failure.
 */
import { createClient } from '@supabase/supabase-js';
import { pageProblems, pageText, wordCount } from '../../src/lib/gate/page-health';

const base = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const { data, error } = await db.from('topic_dossiers').select('slug').eq('published', true).order('slug');
if (error || !data) { console.error('could not list reports:', error?.message); process.exit(1); }

let failed = 0;
const rows: string[] = [];
for (const { slug } of data) for (const view of ['overview', 'deep']) {
  const problems: string[] = [];
  let html = '';
  try {
    const res = await fetch(`${base}/topics/${slug}?view=${view}`, { headers: { 'cache-control': 'no-cache' } });
    html = await res.text();
    if (res.status !== 200) problems.push(`HTTP ${res.status}`);
  } catch (e) { problems.push(`fetch failed: ${(e as Error).message}`); }
  problems.push(...pageProblems(html));
  if (problems.length) failed++;
  rows.push(`${problems.length ? 'FAIL' : 'ok  '} ${view.padEnd(8)} ${slug.slice(0, 60)} (${wordCount(pageText(html))} words)`);
  for (const p of problems) rows.push(`       ${p}`);
}
console.log(rows.join('\n'));
console.log(`\n${data.length} reports, ${data.length * 2} pages, ${failed} failing`);
process.exit(failed ? 1 : 0);
