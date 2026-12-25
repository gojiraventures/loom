/**
 * Read-only health check of every published report, short and full view, on a
 * running site (Mike, 25 Dec: "load all 39 reports ... confirm none has errors,
 * empty sections, or headings with nothing under them").
 *
 *   npx tsx --env-file=.env.local scripts/gate/check-all-pages.mts http://localhost:3100
 *   npx tsx --env-file=.env.local scripts/gate/check-all-pages.mts https://unraveledtruth.com
 *
 * For each page: HTTP 200; no error page or error boundary text; every <section>
 * has text beyond its own headings; every heading has text before the next
 * heading. Exits 1 on any failure.
 */
import { createClient } from '@supabase/supabase-js';

const base = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const { data, error } = await db.from('topic_dossiers').select('slug').eq('published', true).order('slug');
if (error || !data) { console.error('could not list reports:', error?.message); process.exit(1); }

const ERROR_TEXT = /Application error|Internal Server Error|This page couldn.t load|Something went wrong|Unhandled Runtime Error|__next_error__|NEXT_NOT_FOUND|\bundefined\b|\bNaN\b|\[object Object\]/;
const decode = (t: string) => t.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
const text = (h: string) => decode(h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const words = (t: string) => (t ? t.split(' ').length : 0);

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
  const main = html.replace(/<script[\s\S]*?<\/script>/g, ' ');
  const visible = text(main);
  const err = visible.match(ERROR_TEXT);
  if (err) problems.push(`error text "${err[0]}" …${visible.slice(Math.max(0, err.index! - 60), err.index! + 60)}…`);
  // Sections with nothing but their headings.
  for (const m of main.matchAll(/<section\b([^>]*)>([\s\S]*?)<\/section>/g)) {
    const id = /id="([^"]+)"/.exec(m[1])?.[1] ?? '(no id)';
    const all = text(m[2]);
    const heads = [...m[2].matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].map((x) => text(x[1])).join(' ');
    if (words(all) - words(heads) < 5) problems.push(`empty section #${id}: "${all.slice(0, 80)}"`);
  }
  // Headings with nothing under them before the next heading (or the end of the page body).
  const parts = main.split(/(<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>)/g);
  for (let i = 1; i < parts.length; i += 2) {
    const head = text(parts[i]);
    const after = text((parts[i + 1] ?? '').split(/<\/(?:section|article|main)>/)[0]);
    if (head && words(after) < 3) problems.push(`heading with nothing under it: "${head.slice(0, 70)}"`);
  }
  if (problems.length) failed++;
  rows.push(`${problems.length ? 'FAIL' : 'ok  '} ${view.padEnd(8)} ${slug.slice(0, 60)} (${words(visible)} words)`);
  for (const p of problems) rows.push(`       ${p}`);
}
console.log(rows.join('\n'));
console.log(`\n${data.length} reports, ${data.length * 2} pages, ${failed} failing`);
process.exit(failed ? 1 : 0);
