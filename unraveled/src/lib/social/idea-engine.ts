/**
 * Content idea engine (Phase 1: internal signals).
 *
 * Ranks "what should we make social about next" from what our own system knows:
 *   - untapped published articles (no social content yet) rank highest,
 *   - articles whose past social performed well get a boost ("do more angles"),
 *   - concrete angles are pulled from the article itself (jaw-drop findings,
 *     open questions) so each idea is specific, not "post about X".
 *
 * Backs GET /api/muse/ideas. Phase 2 adds external signals (Muse's inbound
 * competitor/zeitgeist trends) as additional candidates, merged here.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { engagementScore, type Engagement } from '@/lib/social/published-posts';

export interface ContentIdea {
  topic: string;
  title: string;
  angle: string;
  article_url: string | null;
  rationale: string;
  score: number;
  suggested_channels: string[];
  source: 'internal';
}

/** Topics whose past social posts performed above zero engagement. */
async function provenTopics(supabase: SupabaseClient): Promise<Set<string>> {
  const since = new Date(Date.now() - 180 * 86_400_000).toISOString();
  const { data: posts } = await supabase
    .from('social_published_posts')
    .select('content_piece_id, metrics')
    .gte('published_at', since)
    .not('metrics', 'eq', '{}');
  const good = (posts ?? []).filter((p) => engagementScore((p.metrics ?? {}) as Partial<Engagement>) > 0);
  if (good.length === 0) return new Set();
  const { data: pieces } = await supabase
    .from('social_content_pieces')
    .select('id, topic')
    .in('id', good.map((p) => p.content_piece_id));
  return new Set((pieces ?? []).map((p) => p.topic as string));
}

export async function rankContentIdeas(supabase: SupabaseClient, limit = 20): Promise<ContentIdea[]> {
  const [{ data: dossiers }, { data: socialTopics }, proven] = await Promise.all([
    supabase.from('topic_dossiers').select('topic, title, slug, synthesized_output').eq('published', true),
    supabase.from('social_content_pieces').select('topic'),
    provenTopics(supabase),
  ]);

  const haveSocial = new Set((socialTopics ?? []).map((r) => r.topic as string));

  const ideas: ContentIdea[] = (dossiers ?? []).map((d) => {
    const out = (d.synthesized_output ?? {}) as {
      jaw_drop_layers?: { title?: string }[];
      open_questions?: string[];
    };
    const angles = [
      ...(out.jaw_drop_layers ?? []).slice(0, 3).map((j) => j.title).filter((t): t is string => !!t),
      ...(out.open_questions ?? []).slice(0, 2),
    ];
    const angle = angles[0] ?? (d.title as string) ?? (d.topic as string);
    const url = d.slug ? `https://www.unraveledtruth.com/topics/${d.slug}` : null;

    const untapped = !haveSocial.has(d.topic as string);
    const isProven = proven.has(d.topic as string);
    const reasons: string[] = [];
    let score = 0;
    if (untapped) { score += 60; reasons.push('no social content yet'); }
    else { score += 20; reasons.push('already has social — new angle'); }
    if (isProven) { score += 30; reasons.push('past social performed well'); }

    return {
      topic: d.topic as string,
      title: (d.title as string) ?? (d.topic as string),
      angle,
      article_url: url,
      rationale: reasons.join('; '),
      score,
      suggested_channels: ['x', 'instagram', 'facebook'],
      source: 'internal' as const,
    };
  });

  return ideas.sort((a, b) => b.score - a.score).slice(0, limit);
}
