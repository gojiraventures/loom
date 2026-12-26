/**
 * Run with every content file (Mike, 25 Dec): for each report a batch changes, find posts that are
 * already published, on every platform, that repeat text the batch removes or show a score, and
 * print their links. Read-only.
 *
 *   npx tsx --env-file=.env.local scripts/gate/live-posts.mts <live-plans.json> <new-plans.json>
 *
 * Both files map slug -> reader plan. Exits 1 if any post is found, so it cannot be skipped quietly.
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { applyEdits, applyHides } from '../../src/lib/gate/hides';
import { readerFields } from '../../src/lib/gate/fields';
import { postsRepeatingRemoved, removedSentences } from '../../src/lib/gate/live-posts';
import type { Edit, Hide } from '../../src/lib/gate/hides';
import type { ReportRow } from '../../src/lib/gate/types';

type Plan = { edits?: Edit[]; hides?: Hide[] };
type Post = { id: string; platform: string; text_content: string | null; supplementary: { published_tweet_url?: string; post_url?: string; caption?: string } | null };

const [beforeFile, afterFile] = process.argv.slice(2);
if (!beforeFile || !afterFile) throw new Error('usage: live-posts.mts <live-plans.json> <new-plans.json>');
const before = JSON.parse(readFileSync(beforeFile, 'utf8')) as Record<string, Plan>;
const after = JSON.parse(readFileSync(afterFile, 'utf8')) as Record<string, Plan>;
const { reports } = JSON.parse(readFileSync('.gate/snapshot.json', 'utf8')) as { reports: ReportRow[] };
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const shown = (r: ReportRow, p: Plan | undefined) => readerFields(applyHides(applyEdits(r, p?.edits ?? []), p?.hides ?? [])).map((f) => f.text);
let total = 0;
for (const slug of Object.keys(after)) {
  const r = reports.find((x) => x.slug === slug);
  if (!r) { console.error(`no report ${slug}`); process.exit(1); }
  const removed = removedSentences(shown(r, before[slug]), shown(r, after[slug]));
  const { data, error } = await db.from('social_content_pieces').select('id, platform, text_content, supplementary').eq('topic', r.topic).eq('status', 'published');
  if (error) { console.error(`could not read posts for ${slug}: ${error.message}`); process.exit(1); }
  const posts = ((data ?? []) as Post[]).map((p) => ({ id: p.id, platform: p.platform, url: p.supplementary?.published_tweet_url ?? p.supplementary?.post_url ?? null,
    text: [p.text_content, p.supplementary?.caption].filter(Boolean).join(' ') }));
  const hits = postsRepeatingRemoved(removed, posts);
  for (const h of hits) console.log(`${slug.slice(0, 40)} | ${h.platform} | ${h.url ?? `(no link; id ${h.id}, posted via Buffer)`} | ${h.reason}: "${h.quote}"`);
  total += hits.length;
}
console.log(`${total} live posts found`);
process.exit(total ? 1 : 0);
