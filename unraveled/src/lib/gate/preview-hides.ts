/**
 * Hide lists for the local removal preview only. In production this returns
 * nothing: no hide is live until it passes the gate and Mike approves it.
 *
 *   GATE_PREVIEW_HIDES=.gate/hides-preview.json npm run dev
 *   /topics/<slug>?view=deep               page with the hides applied
 *   /topics/<slug>?view=deep&preview=before  the same page as it is live
 */
import { readFile } from 'node:fs/promises';
import type { Hide } from './hides';

export async function previewHides(slug: string, preview?: string): Promise<Hide[]> {
  const file = process.env.GATE_PREVIEW_HIDES;
  if (process.env.NODE_ENV === 'production' || !file || preview === 'before') return [];
  try {
    const plan = JSON.parse(await readFile(file, 'utf8')) as Record<string, { hides?: Hide[] }>;
    return plan[slug]?.hides ?? [];
  } catch { return []; }
}
