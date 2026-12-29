/**
 * What readers see of a report: an approved plan of hides and verified repairs,
 * applied on top of the stored report (which is never changed; the freeze stays on).
 *
 * Production: one row per report in `report_reader_plans`, written only by an
 * approved, backed-up SQL file after the gate. Undo = delete the row.
 * Development: a local preview file (GATE_PREVIEW_HIDES) overrides the table;
 * `?preview=before` shows the stored report.
 * Any failure to read or parse a plan means no plan: the stored report shows.
 */
import type { Edit, Hide } from './hides';

/** `sourcesRechecked`: this plan's version passed the publishing gate's source check, so the re-checking note comes off when it is published (R65). */
/**
 * A proof quote (R86 2): for the sentence that starts with (or contains) `claim`, the exact words in cited
 * source number `source` (as the reader sees the numbers) that support it. Code checks the words are in the
 * fetched source; the checker is shown them in context and still judges the sentence.
 */
export interface ProofQuote { claim: string; source: number; quote: string }
export interface ReaderPlan { hides: Hide[]; edits: Edit[]; hideEntities: string[]; hideAudio: boolean; sourcesRechecked: boolean; proofQuotes: ProofQuote[]; proofQuoteErrors: string[] }
export const NO_PLAN: ReaderPlan = { hides: [], edits: [], hideEntities: [], hideAudio: false, sourcesRechecked: false, proofQuotes: [], proofQuoteErrors: [] };

const okQuote = (q: Partial<ProofQuote> | null): q is ProofQuote => !!q && typeof q.claim === 'string' && q.claim.trim() !== '' && Number.isInteger(q.source) && (q.source as number) > 0 && typeof q.quote === 'string' && q.quote.trim() !== '';
/** Usable proof quotes, and a plain description of each entry that is not (R87 2: never dropped silently). */
function proofQuotes(raw: unknown): { proofQuotes: ProofQuote[]; proofQuoteErrors: string[] } {
  if (raw == null) return { proofQuotes: [], proofQuoteErrors: [] };
  if (!Array.isArray(raw)) return { proofQuotes: [], proofQuoteErrors: ['proof_quotes is not a list'] };
  const proofQuotes: ProofQuote[] = [], proofQuoteErrors: string[] = [];
  (raw as (Partial<ProofQuote> | null)[]).forEach((q, i) => {
    if (okQuote(q)) proofQuotes.push({ claim: q.claim, source: q.source, quote: q.quote });
    else proofQuoteErrors.push(`Proof quote ${i + 1} is malformed (it needs a claim, a source number and a quote): ${JSON.stringify(q).slice(0, 160)}`);
  });
  return { proofQuotes, proofQuoteErrors };
}

export function parsePlan(raw: unknown): ReaderPlan {
  if (!raw || typeof raw !== 'object') return NO_PLAN;
  const p = raw as { hides?: unknown; edits?: unknown; hide_entities?: unknown; hide_audio?: unknown; sources_rechecked?: unknown; proof_quotes?: unknown };
  return {
    hides: Array.isArray(p.hides) ? (p.hides as Hide[]) : [],
    edits: Array.isArray(p.edits) ? (p.edits as Edit[]) : [],
    hideEntities: Array.isArray(p.hide_entities) ? (p.hide_entities as string[]).filter((x) => typeof x === 'string') : [],
    hideAudio: p.hide_audio === true,
    sourcesRechecked: p.sources_rechecked === true,
    ...proofQuotes(p.proof_quotes),
  };
}

export async function readerPlan(dossierId: string, slug: string, preview?: string): Promise<ReaderPlan> {
  const file = process.env.GATE_PREVIEW_HIDES;
  if (process.env.NODE_ENV !== 'production' && file) {
    if (preview === 'before') return NO_PLAN;
    try {
      const { readFile } = await import('node:fs/promises');
      const all = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>;
      return parsePlan(all[slug]);
    } catch { return NO_PLAN; }
  }
  try {
    const { createServerSupabaseClient } = await import('@/lib/supabase');
    const { data, error } = await createServerSupabaseClient().from('report_reader_plans').select('plan').eq('dossier_id', dossierId).maybeSingle();
    if (error || !data) return NO_PLAN;
    return parsePlan(data.plan);
  } catch { return NO_PLAN; }
}
