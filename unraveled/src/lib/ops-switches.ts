import { createServerSupabaseClient } from '@/lib/supabase';

/**
 * Operations switches (table ops_switches, migration 014). Only the database
 * owner can flip them; the app can only read them.
 *
 * Fail closed: if the row is missing or the read fails, the switch counts as ON,
 * so an outage never silently restarts a paused writer.
 */
export type OpsSwitch =
  | 'content_freeze'
  | 'research_queue_paused'
  | 'social_posting_paused'
  | 'image_jobs_paused';

export async function switchOn(key: OpsSwitch): Promise<boolean> {
  try {
    const { data, error } = await createServerSupabaseClient()
      .from('ops_switches')
      .select('enabled')
      .eq('key', key)
      .maybeSingle();
    if (error || !data) return true;
    return data.enabled !== false;
  } catch {
    return true;
  }
}

export const PAUSED_MESSAGES: Record<OpsSwitch, string> = {
  content_freeze: 'Content freeze is on: published reports and profiles cannot be changed.',
  research_queue_paused: 'The research queue is paused.',
  social_posting_paused: 'Social posting is paused.',
  image_jobs_paused: 'Scheduled image generation is paused.',
};
