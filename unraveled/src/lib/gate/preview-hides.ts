/**
 * Hide lists and verified repairs for the local preview only. In production
 * this returns nothing: no hide or repair is live until it passes the gate and
 * Mike approves it.
 *
 *   GATE_PREVIEW_HIDES=.gate/hides-preview.json npm run dev
 *   /topics/<slug>?view=deep                 page with the plan applied
 *   /topics/<slug>?view=deep&preview=before  the same page as stored
 */
import { readFile } from 'node:fs/promises';
import type { Edit, Hide } from './hides';

export async function previewPlan(slug: string, preview?: string): Promise<{ hides: Hide[]; edits: Edit[]; hideEntities: string[] }> {
  const none = { hides: [], edits: [], hideEntities: [] };
  const file = process.env.GATE_PREVIEW_HIDES;
  if (process.env.NODE_ENV === 'production' || !file || preview === 'before') return none;
  try {
    const plan = JSON.parse(await readFile(file, 'utf8')) as Record<string, { hides?: Hide[]; edits?: Edit[]; hide_entities?: string[] }>;
    // hide_entities: People & Institutions cards that describe removed claims (by slug).
    return { hides: plan[slug]?.hides ?? [], edits: plan[slug]?.edits ?? [], hideEntities: plan[slug]?.hide_entities ?? [] };
  } catch { return none; }
}
