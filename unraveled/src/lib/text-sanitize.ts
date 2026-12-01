/**
 * Deterministic house-style enforcement for generated prose.
 *
 * The prompts tell every writing step "never use em/en dashes" — but LLMs do
 * not reliably obey "never" instructions, and a single unedited step (or a
 * stray example dash inside a prompt) is enough to leak them into published
 * text. This is the guaranteed backstop: it runs on the final text regardless
 * of what the model did.
 */

/** Replace em/en dashes with house-style punctuation. Never touches other characters. */
export function stripTypographicDashes(text: string): string {
  return text
    // "word — word" (spaced em dash, the common parenthetical/aside usage) -> comma
    .replace(/ +— +/g, ', ')
    // any remaining em dash (no surrounding spaces) -> comma
    .replace(/—/g, ', ')
    // en dash used as a numeric range, e.g. "7,000–10,000" -> "7,000 to 10,000"
    .replace(/(\d)\s*–\s*(\d)/g, '$1 to $2')
    // any remaining en dash -> hyphen
    .replace(/–/g, '-');
}

/**
 * Applies stripTypographicDashes to every string value in an object/array tree,
 * via a JSON round-trip so every nested field is covered without having to
 * enumerate them. Safe because em/en dash characters never appear in JSON
 * syntax, only inside string values.
 */
export function sanitizeDashesDeep<T>(value: T): T {
  const json = JSON.stringify(value);
  if (!json) return value;
  return JSON.parse(stripTypographicDashes(json)) as T;
}

/**
 * Removes pipeline internals that the writer models sometimes copy into
 * reader-facing prose: finding IDs ("(finding b7119a30)"), raw UUID lists,
 * and parenthetical confidence values ("(confidence: 0.91)"). Sentences that
 * talk about scores in prose are handled by the writing prompts and the
 * editorial review; this only removes the mechanical leftovers.
 */
const UUID = String.raw`[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`;
export function stripPipelineArtifacts(text: string): string {
  return text
    // "(67f9459c-..., faa4319c-...)" — parentheses holding only UUIDs
    .replace(new RegExp(String.raw`\s*\(\s*${UUID}(\s*[,;]\s*${UUID})*\s*\)`, 'gi'), '')
    // "(finding b7119a30)", "(finding 654a5b2c, confidence 0.95)", "(see finding x)"
    .replace(/\s*\((?:see\s+)?findings?\s+[0-9a-f]{8}\b[^)]*\)/gi, '')
    // "(confidence: 0.91)", "(confidence 0.95)"
    .replace(/\s*\(\s*confidence:?\s*[01](?:\.\d+)?\s*\)/gi, '')
    // bare "finding 9dc87e0c" left in a sentence → drop the reference
    .replace(/,?\s*\b(?:as noted in |per |see )?findings?\s+[0-9a-f]{8}\b/gi, '')
    // bare UUIDs
    .replace(new RegExp(String.raw`\s*\b${UUID}\b`, 'gi'), '')
    // tidy spacing left behind before punctuation
    .replace(/ +([,.;:])/g, '$1')
    .replace(/ {2,}/g, ' ');
}

/** Dashes + pipeline artifacts on every string in a tree. */
export function sanitizeProseDeep<T>(value: T): T {
  const walk = (v: unknown): unknown =>
    typeof v === 'string' ? stripPipelineArtifacts(stripTypographicDashes(v))
    : Array.isArray(v) ? v.map(walk)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'id' || k.endsWith('_id') || k === 'url' || k === 'doi' ? x : walk(x)]))
    : v;
  return walk(value) as T;
}
