import { createServerSupabaseClient } from '@/lib/supabase';
import { REPORT_TITLE_SELECT, reportTitle } from '@/lib/report-title';

// Legacy hardcoded map — only used as fallback for the three seed topics
// that were published before the DB-driven publish flow existed.
const LEGACY_SLUG_TO_TOPIC: Record<string, string> = {
  'the-great-flood': 'global flood',
  'biblically-accurate-angels': 'biblically accurate angels',
  'watchers-nephilim': 'watchers nephilim',
};

/**
 * Resolves a URL slug to the internal topic key stored in topic_dossiers.
 * Checks the DB first (published dossiers with a slug), falls back to the
 * legacy hardcoded map for the three seed topics.
 */
export async function slugToTopic(slug: string): Promise<string | null> {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from('topic_dossiers')
    .select('topic')
    .eq('slug', slug)
    .eq('published', true)
    .single();

  if (data?.topic) return data.topic;
  return LEGACY_SLUG_TO_TOPIC[slug] ?? null;
}

/**
 * Returns featured published topics for the home page.
 */
export async function getFeaturedTopics(): Promise<{
  slug: string;
  topic: string;
  title: string;
  convergence_score: number;
  key_traditions: string[];
  summary: string | null;
}[]> {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from('topic_dossiers')
    .select(`slug, topic, title, ${REPORT_TITLE_SELECT}, best_convergence_score, key_traditions, summary`)
    .eq('published', true)
    .eq('featured', true)
    .not('slug', 'is', null)
    .order('best_convergence_score', { ascending: false })
    .limit(6);

  return (data ?? []).map((d) => ({
    slug: d.slug,
    topic: d.topic,
    title: reportTitle(d),
    convergence_score: d.best_convergence_score ?? 0,
    key_traditions: d.key_traditions ?? [],
    summary: d.summary,
  }));
}

/**
 * Returns aggregate stats for the dossiers and relationships preview sections.
 */
export async function getDossierStats(): Promise<{
  peopleCount: number;
  groupCount: number;
  locationCount: number;
  relationshipCount: number;
  relationshipTypeCount: number;
  entityCount: number;
}> {
  const supabase = createServerSupabaseClient();
  const [
    { count: peopleCount },
    { count: instCount },
    { count: relCount },
    { count: instRelCount },
    { count: locCount },
    { data: peopleRelTypes },
    { data: instRelTypes },
  ] = await Promise.all([
    supabase.from('people').select('*', { count: 'exact', head: true }),
    supabase.from('institutions').select('*', { count: 'exact', head: true }),
    supabase.from('people_relationships').select('*', { count: 'exact', head: true }),
    supabase.from('institution_relationships').select('*', { count: 'exact', head: true }),
    supabase.from('locations').select('*', { count: 'exact', head: true }),
    supabase.from('people_relationships').select('relationship_type'),
    supabase.from('institution_relationships').select('relationship_type'),
  ]);

  const allTypes = new Set([
    ...(peopleRelTypes ?? []).map((r) => r.relationship_type as string),
    ...(instRelTypes ?? []).map((r) => r.relationship_type as string),
  ]);

  return {
    peopleCount: peopleCount ?? 0,
    groupCount: instCount ?? 0,
    locationCount: locCount ?? 0,
    relationshipCount: (relCount ?? 0) + (instRelCount ?? 0),
    relationshipTypeCount: allTypes.size,
    entityCount: (peopleCount ?? 0) + (instCount ?? 0) + (locCount ?? 0),
  };
}

/**
 * Returns all published topics for the homepage and sitemap.
 */
export async function getPublishedTopics(): Promise<{
  slug: string;
  topic: string;
  title: string;
  convergence_score: number;
  key_traditions: string[];
  summary: string | null;
  published_at: string | null;
}[]> {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from('topic_dossiers')
    .select(`slug, topic, title, ${REPORT_TITLE_SELECT}, best_convergence_score, key_traditions, summary, published_at`)
    .eq('published', true)
    .not('slug', 'is', null)
    .order('best_convergence_score', { ascending: false });

  return (data ?? []).map((d) => ({
    slug: d.slug,
    topic: d.topic,
    title: reportTitle(d),
    convergence_score: d.best_convergence_score ?? 0,
    key_traditions: d.key_traditions ?? [],
    summary: d.summary,
    published_at: d.published_at ?? null,
  }));
}

export interface TopicEntity {
  kind: 'person' | 'institution';
  id: string;
  name: string;
  slug: string;
  bio: string | null;
  role: string;
  context: string | null;
  relevance_score: number;
}

/**
 * Returns the people and institutions referenced by a topic dossier, for the
 * "Entities In This Report" section. people_topics/institution_topics have no
 * declared FK to topic_dossiers, so this joins in JS rather than via PostgREST embed.
 */
export async function getTopicEntities(dossierId: string): Promise<TopicEntity[]> {
  const supabase = createServerSupabaseClient();
  const [{ data: personLinks }, { data: instLinks }] = await Promise.all([
    supabase.from('people_topics').select('person_id, role, context, relevance_score').eq('topic_id', dossierId),
    supabase.from('institution_topics').select('institution_id, role, context, relevance_score').eq('topic_id', dossierId),
  ]);

  const personIds = [...new Set((personLinks ?? []).map((l) => l.person_id))];
  const instIds = [...new Set((instLinks ?? []).map((l) => l.institution_id))];

  const [{ data: people }, { data: institutions }] = await Promise.all([
    personIds.length
      ? supabase.from('people').select('id, full_name, slug, short_bio').in('id', personIds).eq('status', 'published').not('slug', 'is', null)
      : Promise.resolve({ data: [] as { id: string; full_name: string; slug: string | null; short_bio: string | null }[] }),
    instIds.length
      ? supabase.from('institutions').select('id, name, slug, short_bio').in('id', instIds).eq('status', 'published').not('slug', 'is', null)
      : Promise.resolve({ data: [] as { id: string; name: string; slug: string | null; short_bio: string | null }[] }),
  ]);

  const peopleById = new Map((people ?? []).map((p) => [p.id, p]));
  const instById = new Map((institutions ?? []).map((i) => [i.id, i]));

  const byKey = new Map<string, TopicEntity>();
  for (const link of personLinks ?? []) {
    const p = peopleById.get(link.person_id);
    if (!p?.slug) continue;
    const key = `person:${p.id}`;
    const existing = byKey.get(key);
    if (existing && existing.relevance_score >= (link.relevance_score ?? 0)) continue;
    byKey.set(key, {
      kind: 'person', id: p.id, name: p.full_name, slug: p.slug, bio: p.short_bio,
      role: link.role, context: link.context, relevance_score: link.relevance_score ?? 0,
    });
  }
  for (const link of instLinks ?? []) {
    const i = instById.get(link.institution_id);
    if (!i?.slug) continue;
    const key = `institution:${i.id}`;
    const existing = byKey.get(key);
    if (existing && existing.relevance_score >= (link.relevance_score ?? 0)) continue;
    byKey.set(key, {
      kind: 'institution', id: i.id, name: i.name, slug: i.slug, bio: i.short_bio,
      role: link.role, context: link.context, relevance_score: link.relevance_score ?? 0,
    });
  }

  return [...byKey.values()].sort((a, b) => b.relevance_score - a.relevance_score);
}

/**
 * Returns the hero image URL for a topic (featured + approved, or first approved).
 */
export async function getTopicHeroImage(topic: string): Promise<string | null> {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from('topic_images')
    .select('cropped_url, image_url')
    .eq('topic', topic)
    .eq('status', 'approved')
    .order('featured', { ascending: false })
    .order('quality_score', { ascending: false })
    .limit(1)
    .single();

  if (!data) return null;
  return data.cropped_url ?? data.image_url ?? null;
}
