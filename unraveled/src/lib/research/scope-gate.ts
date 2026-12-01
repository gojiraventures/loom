/**
 * Research yield gate.
 *
 * Specialist agents are built for ancient, mythological and archaeological
 * material. Given a topic outside that (e.g. a contemporary funding network),
 * they correctly decline — but each decline is still stored as a "finding",
 * and without this gate the pipeline synthesized those refusals into a
 * published article about the pipeline's own failure.
 *
 * A refusal is recognised by what agents actually emit: the claim says the
 * topic is outside the agent's domain, and/or the only source cited is the
 * agent's own instructions ("Agent Mandate", "Platform Core Rules").
 *
 * Fail closed: when too little usable research remains, stop before
 * cross-validation/synthesis and surface the reason, rather than writing.
 */

interface FindingLike {
  claim_text?: string | null;
  sources?: unknown;
}

const REFUSAL_CLAIM_RE = new RegExp([
  String.raw`\b(outside|beyond)\b[^.]{0,60}\b(domain|scope|expertise|remit|mandate|purview)\b`,
  String.raw`\bnot\b[^.]{0,30}\b(within|in)\b[^.]{0,20}\b(my|the agent'?s|its|their)\b[^.]{0,30}\b(domain|scope|expertise|remit)\b`,
  String.raw`\bdomain[- ]mismatch\b`,
  String.raw`\b(no|without) (methodological )?(purchase|applicability|relevance)\b[^.]{0,40}\b(contemporary|modern|this topic)\b`,
  String.raw`\b(inapplicable|not applicable)\b[^.]{0,40}\b(contemporary|modern|socio-?political|this topic)\b`,
  String.raw`\bmy (designated |defined )?(role|mandate|domain)\b[^.]{0,80}\bnot\b`,
  String.raw`\bpertains to contemporary\b`,
].join('|'), 'i');

// Null results ("No documented Aboriginal traditions contain references to …").
// Counted toward the yield gate only: a null result can be real skeptic
// evidence, so it is never removed from synthesis input.
const NULL_RESULT_RE = /^\s*(there are )?no (documented|known|surviving|available)\b[^.]{0,120}\b(contain|reference|references|depict|describe|mention|allude)/i;

const SELF_SOURCE_RE = /agent (instructions|mandate)|platform core rules|unraveled(\.ai)? agent/i;

function citesOnlyOwnInstructions(sources: unknown): boolean {
  if (!Array.isArray(sources) || sources.length === 0) return false;
  return sources.every((s) => {
    const src = s as { title?: string | null; page_or_section?: string | null };
    return SELF_SOURCE_RE.test(`${src.title ?? ''} ${src.page_or_section ?? ''}`)
      || /mandate/i.test(src.page_or_section ?? '');
  });
}

/** "No documented X tradition references the topic": real for the skeptic, padding everywhere else. */
export function isNullResult(f: FindingLike): boolean {
  return NULL_RESULT_RE.test(f.claim_text ?? '');
}

export function isScopeRefusal(f: FindingLike): boolean {
  return citesOnlyOwnInstructions(f.sources) || REFUSAL_CLAIM_RE.test(f.claim_text ?? '');
}

/** Findings minus agents' "outside my domain" refusals; use as synthesis input. */
export function usableFindings<T extends FindingLike>(findings: T[]): T[] {
  return findings.filter((f) => !isScopeRefusal(f));
}

/** Minimum findings that must survive refusal-filtering to justify an article. */
export const MIN_USABLE_FINDINGS = 10;
/** Above this share of refusals, the agent roster doesn't fit the topic. */
export const MAX_REFUSAL_SHARE = 0.5;

export interface ResearchYield {
  total: number;
  refusals: number;
  usable: number;
  ok: boolean;
  reason: string | null;
}

export function assessResearchYield(findings: FindingLike[]): ResearchYield {
  const total = findings.length;
  const refusals = findings.filter((f) => isScopeRefusal(f) || NULL_RESULT_RE.test(f.claim_text ?? '')).length;
  const usable = total - refusals;
  const share = total === 0 ? 1 : refusals / total;
  const ok = usable >= MIN_USABLE_FINDINGS && share <= MAX_REFUSAL_SHARE;
  const reason = ok ? null
    : `Research found too little usable material to write an article: ${refusals} of ${total} findings were agents saying the topic is outside their field or finding nothing relevant (${usable} usable, need ${MIN_USABLE_FINDINGS}+ and under ${Math.round(MAX_REFUSAL_SHARE * 100)}% refusals). The agent roster likely doesn't cover this kind of topic.`;
  return { total, refusals, usable, ok, reason };
}

/**
 * Post-synthesis check: is the article about the topic, or about our own
 * research process? Counts self-referential language in the reader-facing
 * summary and findings. The Weinstein-Thiel run produced an article whose
 * subject was the agents' refusals.
 */
const META_RE = /\b(specialist )?agents?\b|\bresearch (apparatus|pipeline|system|machine)\b|\bdomain[- ]mismatch\b|\bevidence index\b/gi;
export const MAX_META_MENTIONS = 6;

export function selfReferenceCount(output: { executive_summary?: string | null; key_findings?: { finding?: string | null }[] | null } | null): number {
  if (!output) return 0;
  const text = [output.executive_summary ?? '', ...(output.key_findings ?? []).map((k) => k.finding ?? '')].join('\n');
  return (text.match(META_RE) ?? []).length;
}

export function isAboutOwnProcess(output: Parameters<typeof selfReferenceCount>[0]): boolean {
  return selfReferenceCount(output) > MAX_META_MENTIONS;
}
