import { createServerSupabaseClient } from '@/lib/supabase';

export type RedirectEntityType = 'person' | 'institution' | 'location' | 'topic';

/**
 * If an entity slug was merged or renamed away, return the survivor slug so the
 * old URL can 308-redirect instead of 404ing. Backed by the `slug_redirects`
 * table. Fail-safe: any error returns null (the caller then 404s as before).
 */
export async function lookupRedirect(entityType: RedirectEntityType, slug: string): Promise<string | null> {
  try {
    const supabase = createServerSupabaseClient();
    const { data } = await supabase
      .from('slug_redirects')
      .select('to_slug')
      .eq('entity_type', entityType)
      .eq('from_slug', slug)
      .maybeSingle();
    const to = (data as { to_slug?: string } | null)?.to_slug;
    return to && to !== slug ? to : null;
  } catch {
    return null;
  }
}
