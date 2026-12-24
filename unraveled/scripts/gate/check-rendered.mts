/**
 * Read-only end-to-end check of the pages readers actually get: fetches each
 * report (short and full view), strips the HTML, and searches the visible text
 * plus the page metadata (description, keywords, tags) for every removed claim.
 * Also reports whether the audio player is present.
 *
 *   npx tsx scripts/gate/check-rendered.mts http://localhost:3100
 *   npx tsx scripts/gate/check-rendered.mts https://unraveledtruth.com     (live check after go)
 *
 * Exits 1 on any hit, or if a page does not answer 200.
 */
import { readFileSync } from 'node:fs';

const base = (process.argv[2] ?? 'http://localhost:3100').replace(/\/$/, '');
const plans = JSON.parse(readFileSync('.gate/hides-preview.json', 'utf8')) as Record<string, { hide_audio: boolean }>;
const src = readFileSync('scripts/gate/build-preview-plan.mts', 'utf8');
const start = src.indexOf('const CLAIM_PATTERNS');
const block = src.slice(start, src.indexOf('\n};', start) + 3);
const CLAIM_PATTERNS = new Function(block.replace(/^const CLAIM_PATTERNS[^=]*=/, 'return'))() as Record<string, RegExp[]>;

const decode = (t: string) => t.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
let failed = false;
for (const slug of Object.keys(plans)) for (const view of ['overview', 'deep']) {
  const res = await fetch(`${base}/topics/${slug}?view=${view}`, { headers: { 'cache-control': 'no-cache' } });
  const h = await res.text();
  const body = decode(h.replace(/<script[\s\S]*?<\/script>/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const meta = decode([...h.matchAll(/<meta[^>]+content="([^"]*)"/g)].map((m) => m[1]).join(' '));
  const text = `${body} ${meta}`;
  const hits = (CLAIM_PATTERNS[slug] ?? []).flatMap((re) => { const m = text.match(re); return m ? [`${re} …${text.slice(Math.max(0, m.index! - 60), m.index! + 80)}…`] : []; });
  const audio = /\.(wav|mp3)\b/.test(h);
  const audioWrong = plans[slug].hide_audio && audio;
  if (res.status !== 200 || hits.length || audioWrong) failed = true;
  console.log(`${res.status} ${slug.slice(0, 28)} ${view}: ${body.split(' ').length} words, audio ${audio ? 'shown' : 'hidden'}${audioWrong ? ' (SHOULD BE HIDDEN)' : ''}, ${hits.length} removed-claim hits`);
  for (const x of hits) console.log('    ', x);
}
process.exit(failed ? 1 : 0);
