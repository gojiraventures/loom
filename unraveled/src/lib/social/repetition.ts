/**
 * Repetition controls for a generated social pack.
 *
 * Muse's feedback on the first pack: one topic produced LUCIFER 8x, Mount Graham
 * 12x, the same hooks recycled across the week. Followers overlap across
 * channels, so reruns read as filler. These are deterministic, model-free checks
 * run AFTER generation and BEFORE insert:
 *   - near-duplicate pieces on the same platform are dropped,
 *   - a fact budget / hook-uniqueness / entity-cap report is computed,
 *   - machinery language (score, pipeline, agents, "/100") is detected so it
 *     never reaches public copy.
 *
 * Nothing here calls a model; it is cheap, testable, and runs on every pack.
 */

export interface PieceLike {
  platform: string;
  content_type: string;
  text_content: string;
  supplementary: Record<string, unknown> | null;
}

export interface Fact {
  id: string;
  text: string;
}

export interface RepetitionReport {
  dropped_near_duplicates: number;
  fact_overuse: string[]; // fact ids used in more than maxPerFact pieces
  hook_collisions: string[]; // hook_fact_ids opening more than one piece
  entity_overuse: string[]; // entities that are the subject of more than entityCap pieces
  machinery_flags: { content_type: string; terms: string[] }[];
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'of', 'to', 'in', 'on', 'for', 'with',
  'at', 'by', 'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'it',
  'its', 'this', 'that', 'these', 'those', 'their', 'they', 'them', 'we', 'our',
  'you', 'your', 'he', 'she', 'his', 'her', 'not', 'no', 'so', 'if', 'than',
  'then', 'into', 'over', 'about', 'what', 'which', 'who', 'how', 'why', 'when',
]);

/** Machinery / internal-process words that must never appear in public copy. */
const MACHINERY = /\b(score[ds]?|scoring|agents?|pipeline|swarm|convergence score|confidence (?:score|number)|jaw[- ]?drop)\b/gi;
const SCORE_FRACTION = /\b\d{1,3}\s*\/\s*100\b/g;

/** Pull the full visible text of a piece (body + thread posts + slide text). */
export function pieceText(p: PieceLike): string {
  const parts = [p.text_content ?? ''];
  const supp = p.supplementary ?? {};
  if (Array.isArray(supp.posts)) parts.push((supp.posts as string[]).join(' '));
  if (Array.isArray(supp.slides)) {
    for (const s of supp.slides as { header?: string; body?: string }[]) {
      parts.push([s.header, s.body].filter(Boolean).join(' '));
    }
  }
  if (typeof supp.caption === 'string') parts.push(supp.caption);
  const kit = supp.headline_kit as Record<string, unknown> | undefined;
  if (kit) for (const v of Object.values(kit)) if (typeof v === 'string') parts.push(v);
  return parts.join(' ');
}

/** Content-bearing token set, for Jaccard similarity. */
export function tokenSet(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  return new Set(words);
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

/** Terms flagged as machinery language in a piece's visible text. */
export function machineryTerms(text: string): string[] {
  const hits = new Set<string>();
  for (const m of text.matchAll(MACHINERY)) hits.add(m[0].toLowerCase());
  for (const m of text.matchAll(SCORE_FRACTION)) hits.add(m[0].replace(/\s+/g, ''));
  return [...hits];
}

/**
 * Drop pieces whose visible text is >= threshold similar to an earlier KEPT
 * piece on the same platform. Keeps the first occurrence (earlier day_offset /
 * sort_order win if callers pre-sort). Launch-set cross-platform echoes (thread
 * + carousel + summary on day 0) are intentional and preserved — this only
 * removes same-platform reruns of the same words.
 */
export function dedupePieces<T extends PieceLike>(
  pieces: T[],
  threshold = 0.6,
): { kept: T[]; dropped: T[] } {
  const kept: T[] = [];
  const dropped: T[] = [];
  const keptTokensByPlatform = new Map<string, Set<string>[]>();

  for (const p of pieces) {
    const tokens = tokenSet(pieceText(p));
    const priors = keptTokensByPlatform.get(p.platform) ?? [];
    const isDup = priors.some((prior) => jaccard(tokens, prior) >= threshold);
    if (isDup) {
      dropped.push(p);
      continue;
    }
    kept.push(p);
    priors.push(tokens);
    keptTokensByPlatform.set(p.platform, priors);
  }
  return { kept, dropped };
}

interface BudgetPiece extends PieceLike {
  fact_ids?: string[];
  hook_fact_id?: string;
  entities?: { name?: string }[];
}

/**
 * Report (not enforce) fact-budget, hook-uniqueness and entity-cap violations,
 * plus any machinery language. Reporting rather than hard-dropping keeps the
 * pack at its target size; the numbers steer the next prompt and surface in the
 * generate response so the operator sees drift.
 */
export function repetitionReport(
  pieces: BudgetPiece[],
  dropped: number,
  opts: { maxPerFact?: number; entityCap?: number } = {},
): RepetitionReport {
  const maxPerFact = opts.maxPerFact ?? 2;
  const entityCap = opts.entityCap ?? 3;

  const factUse = new Map<string, number>();
  const hookUse = new Map<string, number>();
  const entityUse = new Map<string, number>();
  const machinery_flags: { content_type: string; terms: string[] }[] = [];

  for (const p of pieces) {
    for (const id of p.fact_ids ?? []) factUse.set(id, (factUse.get(id) ?? 0) + 1);
    if (p.hook_fact_id) hookUse.set(p.hook_fact_id, (hookUse.get(p.hook_fact_id) ?? 0) + 1);
    for (const e of p.entities ?? []) {
      const name = (e.name ?? '').trim().toLowerCase();
      if (name) entityUse.set(name, (entityUse.get(name) ?? 0) + 1);
    }
    const terms = machineryTerms(pieceText(p));
    if (terms.length) machinery_flags.push({ content_type: p.content_type, terms });
  }

  return {
    dropped_near_duplicates: dropped,
    fact_overuse: [...factUse.entries()].filter(([, n]) => n > maxPerFact).map(([id]) => id),
    hook_collisions: [...hookUse.entries()].filter(([, n]) => n > 1).map(([id]) => id),
    entity_overuse: [...entityUse.entries()].filter(([, n]) => n > entityCap).map(([name]) => name),
    machinery_flags,
  };
}
