/**
 * Cost guard for Muse-triggered generation.
 *
 * Generation spends model money, and Muse could loop. Two cheap, data-derived
 * limits (no new table needed — reads social_content_pieces.created_at):
 *   - per-topic cooldown: block regenerating the same topic within N minutes.
 *   - daily cap: block fanning out beyond N distinct topics per UTC day.
 *
 * Deliberately approximate — a hard spend ceiling, not accounting. A failed
 * check returns a reason the route surfaces as 429.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface GuardConfig {
  dailyCap?: number;
  cooldownMinutes?: number;
}

export interface GuardResult {
  allowed: boolean;
  reason?: string;
  /** Seconds to wait before retrying, for a Retry-After header on the 429. */
  retryAfterSeconds?: number;
}

export async function checkGenerationGuard(
  supabase: SupabaseClient,
  topic: string,
  cfg: GuardConfig = {},
): Promise<GuardResult> {
  const dailyCap = cfg.dailyCap ?? 25;
  const cooldownMinutes = cfg.cooldownMinutes ?? 10;

  // Per-topic cooldown — latest piece created for this topic.
  const { data: latest } = await supabase
    .from('social_content_pieces')
    .select('created_at')
    .eq('topic', topic)
    .order('created_at', { ascending: false })
    .limit(1);
  const last = latest?.[0]?.created_at as string | undefined;
  if (last) {
    const elapsedMs = Date.now() - Date.parse(last);
    const cooldownMs = cooldownMinutes * 60_000;
    if (elapsedMs < cooldownMs) {
      return {
        allowed: false,
        reason: `This topic was generated less than ${cooldownMinutes} minutes ago; cooldown active.`,
        retryAfterSeconds: Math.ceil((cooldownMs - elapsedMs) / 1000),
      };
    }
  }

  // Daily cap — distinct topics with pieces created since UTC midnight.
  const startOfDay = new Date();
  startOfDay.setUTCHours(0, 0, 0, 0);
  const { data: today } = await supabase
    .from('social_content_pieces')
    .select('topic')
    .gte('created_at', startOfDay.toISOString());
  const topics = new Set((today ?? []).map((r) => r.topic as string));
  if (!topics.has(topic) && topics.size >= dailyCap) {
    // Retry after UTC midnight when the daily window resets.
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    return {
      allowed: false,
      reason: `Daily generation cap reached (${dailyCap} topics today).`,
      retryAfterSeconds: Math.ceil((tomorrow.getTime() - Date.now()) / 1000),
    };
  }

  return { allowed: true };
}
