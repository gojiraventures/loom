import { createServerSupabaseClient } from '@/lib/supabase';
import type { SynthesizedOutput } from '../types';
import { sanitizeProseDeep } from '@/lib/text-sanitize';

/**
 * True when a topic already has a live article. Automatic research runs must
 * not overwrite it (a new session on the same topic key replaced a published
 * article's text and title in place); only deliberate admin actions may.
 */
export async function isTopicPublished(topic: string): Promise<boolean> {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase.from('topic_dossiers').select('published').eq('topic', topic).maybeSingle();
  return Boolean(data?.published);
}

export async function upsertTopicDossier(params: {
  topic: string;
  title: string;
  synthesized_output: SynthesizedOutput;
  finding_count: number;
  source_count: number;
  convergence_score: number;
  traditions: string[];
  open_questions: string[];
  /** Deliberate admin actions only (re-synthesize, deep dive, approved round). */
  allowPublishedOverwrite?: boolean;
}): Promise<void> {
  if (!params.allowPublishedOverwrite && await isTopicPublished(params.topic)) {
    throw new Error(`"${params.topic}" has a live article; an automatic run may not overwrite it`);
  }
  const supabase = createServerSupabaseClient();
  const output = sanitizeProseDeep(params.synthesized_output);
  const { error } = await supabase.from('topic_dossiers').upsert({
    topic: params.topic,
    title: output.title || params.title,
    summary: output.subtitle ?? output.executive_summary,
    synthesized_output: output,
    best_convergence_score: params.convergence_score,
    key_traditions: params.traditions,
    key_open_questions: params.open_questions,
    last_researched_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }, { onConflict: 'topic' });
  if (error) throw new Error(`upsertTopicDossier: ${error.message}`);

  // Increment counters
  await Promise.resolve(
    supabase.rpc('increment_dossier_counters', {
      p_topic: params.topic,
      p_findings: params.finding_count,
      p_sources: params.source_count,
    }),
  ).catch(() => null);
}

export async function getDossier(topic: string) {
  const supabase = createServerSupabaseClient();
  const { data } = await supabase
    .from('topic_dossiers')
    .select()
    .eq('topic', topic)
    .single();
  return data;
}
