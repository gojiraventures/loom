/**
 * Read-only: what else a reader or listener can meet besides the report text —
 * People & Institutions cards, audio scripts, share descriptions and social copy —
 * for the removed-claim sweep.
 *
 *   npx tsx --env-file=.env.local scripts/gate/extras.mts <slug> ... > .gate/extras.json
 */
import { createServerSupabaseClient } from '../../src/lib/supabase';
import { getTopicEntities } from '../../src/lib/topics';

const slugs = process.argv.slice(2);
const sb = createServerSupabaseClient();
const { data: dossiers, error } = await sb.from('topic_dossiers').select('id, slug, topic, audio_url, audio_script, summary').in('slug', slugs);
if (error) throw new Error(error.message);
const { data: pieces, error: e2 } = await sb.from('social_content_pieces').select('id, topic, platform, status, text_content').in('topic', (dossiers ?? []).map((d) => d.topic));
if (e2) throw new Error(e2.message);
const entities = Object.fromEntries(await Promise.all((dossiers ?? []).map(async (d) => [d.slug, await getTopicEntities(d.id)] as const)));
console.log(JSON.stringify({ taken_at: new Date().toISOString(), dossiers, pieces, entities }, null, 1));
