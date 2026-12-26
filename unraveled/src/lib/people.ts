import { createServerSupabaseClient } from '@/lib/supabase';
import { REPORT_TITLE_SELECT, reportTitle } from '@/lib/report-title';

export interface PersonRow {
  id: string;
  slug: string | null;
  full_name: string;
  known_as: string[] | null;
  short_bio: string | null;
  bio: string | null;
  born_date: string | null;
  born_location: string | null;
  died_date: string | null;
  nationality: string | null;
  credibility_tier: string;
  current_role: string | null;
  work_history: unknown;
  education: unknown;
  notable_claims: unknown;
  key_positions: string[] | null;
  website_url: string | null;
  twitter_handle: string | null;
  wikipedia_url: string | null;
  grokipedia_url: string | null;
  photo_url: string | null;
  photo_storage_path: string | null;
  photo_status: string | null;
  status: string | null;
  featured: boolean;
  faith: string | null;
  faith_status: string | null;
  political_party: string | null;
  political_party_status: string | null;
  created_at: string;
  updated_at: string;
  last_researched_at: string | null;
}

export interface PersonCard extends PersonRow {
  relationship_count: number;
  media_count: number;
  topic_count: number;
}

export interface BioSection {
  id: string;
  person_id: string;
  section_type: string;
  title: string;
  content: string;
  sort_order: number;
  sources: unknown;
  agent_generated: boolean;
  manually_edited: boolean;
}

export interface PersonRelationship {
  id: string;
  source_id: string;
  source_name: string;
  source_slug: string | null;
  target_id: string;
  target_name: string;
  target_slug: string | null;
  relationship_type: string;
  description: string | null;
  strength: number;
  bidirectional: boolean;
  start_year: string | null;
  end_year: string | null;
  epistemic_status: string | null;
  confidence: number | null;
  evidence: unknown;
}

export interface PersonMedia {
  id: string;
  person_id: string;
  media_type: string;
  title: string;
  platform: string | null;
  url: string | null;
  thumbnail_url: string | null;
  published_date: string | null;
  duration_minutes: number | null;
  description: string | null;
  approved: boolean;
  featured: boolean;
}

export interface PersonSocial {
  id: string;
  platform: string;
  url: string;
  handle: string | null;
  verified: boolean;
  follower_count: number | null;
  sort_order: number;
  platform_name?: string;
  icon_name?: string;
  platform_color?: string;
}

export interface PersonBook {
  id: string;
  book_id: string;
  relationship: string;
  context: string | null;
  title: string;
  author_name: string;
  cover_url: string | null;
  amazon_url: string | null;
  published_year: string | null;
  description: string | null;
}

export async function listPeople(opts?: { status?: string }): Promise<PersonCard[]> {
  const supabase = createServerSupabaseClient();
  let query = supabase.from('people_cards').select('*').order('full_name');
  if (opts?.status) query = query.eq('status', opts.status);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as PersonCard[];
}

export async function getPersonBySlug(slug: string): Promise<PersonCard | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people_cards')
    .select('*')
    .eq('slug', slug)
    .single();
  if (error) return null;
  return data as PersonCard;
}

export async function getPersonById(id: string): Promise<PersonRow | null> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people')
    .select('*')
    .eq('id', id)
    .single();
  if (error) return null;
  return data as PersonRow;
}

export async function getBioSections(personId: string): Promise<BioSection[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people_bio_sections')
    .select('*')
    .eq('person_id', personId)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as BioSection[];
}

export async function getPersonConnections(personId: string): Promise<PersonRelationship[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people_connections')
    .select('*')
    .or(`source_id.eq.${personId},target_id.eq.${personId}`);
  if (error) throw error;
  // Normalize so "source" is always this person and "target" is always the
  // other party — people_connections stores each relationship from one fixed
  // direction, but this page needs it framed relative to whichever person it's on.
  // Bidirectional relationships come back once per direction; keep one.
  const seen = new Set<string>();
  return ((data ?? []) as PersonRelationship[])
    .filter((r) => !seen.has(r.id) && Boolean(seen.add(r.id)))
    .map((r) =>
      r.source_id === personId
        ? r
        : {
            ...r,
            source_id: r.target_id,
            source_name: r.target_name,
            source_slug: r.target_slug,
            target_id: r.source_id,
            target_name: r.source_name,
            target_slug: r.source_slug,
          },
    )
    .sort((a, b) => b.strength - a.strength);
}

export async function getPersonMedia(personId: string, approvedOnly = true): Promise<PersonMedia[]> {
  const supabase = createServerSupabaseClient();
  let query = supabase
    .from('people_media')
    .select('*')
    .eq('person_id', personId)
    .order('published_date', { ascending: false });
  if (approvedOnly) query = query.eq('approved', true);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as PersonMedia[];
}

export async function getPersonSocials(personId: string): Promise<PersonSocial[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people_social_display')
    .select('*')
    .eq('person_id', personId)
    .order('sort_order');
  if (error) throw error;
  return (data ?? []) as PersonSocial[];
}

export async function getPersonBooks(personId: string): Promise<PersonBook[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people_books_link')
    .select(`
      id, book_id, relationship, context,
      books (title, author_name, cover_url, amazon_url, published_year, description)
    `)
    .eq('person_id', personId);
  if (error) throw error;
  return ((data ?? []) as unknown[]).map((row: unknown) => {
    const r = row as Record<string, unknown>;
    const book = r.books as Record<string, unknown>;
    return {
      id: r.id as string,
      book_id: r.book_id as string,
      relationship: r.relationship as string,
      context: r.context as string | null,
      title: book?.title as string,
      author_name: book?.author_name as string,
      cover_url: book?.cover_url as string | null,
      amazon_url: book?.amazon_url as string | null,
      published_year: book?.published_year as string | null,
      description: book?.description as string | null,
    };
  });
}

export async function upsertPerson(data: Partial<PersonRow> & { full_name: string }): Promise<PersonRow> {
  const supabase = createServerSupabaseClient();
  const { data: result, error } = await supabase
    .from('people')
    .upsert(data, { onConflict: 'slug' })
    .select()
    .single();
  if (error) throw error;
  return result as PersonRow;
}

export async function upsertBioSection(data: Omit<BioSection, 'id'> & { id?: string }): Promise<void> {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase
    .from('people_bio_sections')
    .upsert(data, { onConflict: 'id' });
  if (error) throw error;
}

export async function upsertRelationship(data: {
  person_a_id: string;
  person_b_id: string;
  relationship_type: string;
  description?: string;
  strength?: number;
  bidirectional?: boolean;
  start_year?: string;
}): Promise<void> {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase
    .from('people_relationships')
    .upsert(data, { onConflict: 'person_a_id,person_b_id,relationship_type' });
  if (error) throw error;
}

export interface PersonInstitutionAffiliation {
  id: string;
  institution_id: string;
  institution_name: string;
  institution_slug: string | null;
  institution_type: string | null;
  relationship: string;
  role_title: string | null;
  description: string | null;
  start_year: string | null;
  end_year: string | null;
  covert: boolean;
  declassified: boolean;
  membership_status: string;
}

export async function getPersonInstitutions(personId: string): Promise<PersonInstitutionAffiliation[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('people_institutions')
    .select(`
      id, institution_id, relationship, role_title, description,
      start_year, end_year, covert, declassified, membership_status,
      institutions (name, slug, institution_type)
    `)
    .eq('person_id', personId)
    .eq('review_state', 'approved')
    .order('start_year', { ascending: false });
  if (error) return [];
  return ((data ?? []) as unknown[]).map((row: unknown) => {
    const r = row as Record<string, unknown>;
    const inst = r.institutions as Record<string, unknown>;
    return {
      id: r.id as string,
      institution_id: r.institution_id as string,
      institution_name: inst?.name as string,
      institution_slug: inst?.slug as string | null,
      institution_type: inst?.institution_type as string | null,
      relationship: r.relationship as string,
      role_title: r.role_title as string | null,
      description: r.description as string | null,
      start_year: r.start_year as string | null,
      end_year: r.end_year as string | null,
      covert: r.covert as boolean,
      declassified: r.declassified as boolean,
      membership_status: (r.membership_status as string) ?? 'unknown',
    };
  });
}

import type { DiscourseEntry } from '@/components/PublicDiscourseSection';
export type { DiscourseEntry };

export async function getPersonDiscourse(personId: string): Promise<DiscourseEntry[]> {
  const supabase = createServerSupabaseClient();
  const { data, error } = await supabase
    .from('public_discourse')
    .select('id, sentiment, claim, claim_source, claim_source_url, response_summary, response_source, response_source_url, extracted_by')
    .eq('person_id', personId)
    .order('sentiment');
  if (error) return [];
  return (data ?? []) as DiscourseEntry[];
}

export interface PersonTopic {
  topic_id: string;
  title: string;
  slug: string;
  summary: string | null;
  best_convergence_score: number | null;
  role: string;
  context: string | null;
  published_at: string | null;
  key_traditions: string[] | null;
  relevance_score: number;
}

// people_topics.topic_id has no declared FK to topic_dossiers.id in the DB, so a
// PostgREST embedded join (`topic_dossiers!inner(...)`) errors every time — this
// fetches the junction rows and dossiers separately and merges them in JS instead.
export async function getPersonTopics(personId: string): Promise<PersonTopic[]> {
  const supabase = createServerSupabaseClient();
  const { data: links, error } = await supabase
    .from('people_topics')
    .select('topic_id, role, context, relevance_score')
    .eq('person_id', personId);
  if (error || !links?.length) return [];

  const topicIds = [...new Set(links.map((l) => l.topic_id))];
  const { data: dossiers } = await supabase
    .from('topic_dossiers')
    .select(`id, title, ${REPORT_TITLE_SELECT}, slug, summary, best_convergence_score, published_at, key_traditions`)
    .in('id', topicIds)
    .eq('published', true)
    .not('slug', 'is', null);
  const dossierById = new Map((dossiers ?? []).map((d) => [d.id, d]));

  // A person can have multiple roles on the same topic (e.g. "witness" and
  // "whistleblower") — collapse to one card per topic, keeping the strongest role.
  const byTopic = new Map<string, PersonTopic>();
  for (const link of links) {
    const d = dossierById.get(link.topic_id);
    if (!d) continue;
    const existing = byTopic.get(link.topic_id);
    if (existing && existing.relevance_score >= (link.relevance_score ?? 0)) continue;
    byTopic.set(link.topic_id, {
      topic_id: d.id,
      title: reportTitle(d),
      slug: d.slug,
      summary: d.summary,
      best_convergence_score: d.best_convergence_score,
      role: link.role,
      context: link.context,
      published_at: d.published_at,
      key_traditions: d.key_traditions,
      relevance_score: link.relevance_score ?? 0,
    });
  }

  return [...byTopic.values()].sort((a, b) => b.relevance_score - a.relevance_score);
}

export async function deletePerson(id: string): Promise<void> {
  const supabase = createServerSupabaseClient();
  const { error } = await supabase.from('people').delete().eq('id', id);
  if (error) throw error;
}
