/**
 * Phase 8b — Relationship Extraction
 *
 * After entities are extracted (see entity-extractor.ts), this proposes the
 * EDGES between them: who collaborated with whom, who funded what, who belonged
 * to which institution. Until now the graph's edges were hand-authored one at a
 * time; this is what lets the pipeline populate the graph itself.
 *
 * Every proposed edge is a CLAIM, not published truth. It carries:
 *   - evidence     the finding sources that support it (never fabricated)
 *   - confidence   DERIVED from those sources' tiers — never a model number
 *                  (CLAUDE.md "CONFIDENCE NUMBERS")
 *   - status       documented / suspected / disputed, floored so a single
 *                  source can never read as "documented"
 *   - disposition  auto-approved or queued for human review, per the locked
 *                  policy in edge-provenance.ts (incl. the living-private-
 *                  individual defamation hard stop)
 *
 * Relationship types are constrained: each edge table has a CHECK constraint
 * that only permits a fixed vocabulary. We resolve each entity's type first,
 * tell the model which vocabulary applies, and validate every proposed token
 * against the allowed set — skipping (never erroring) anything unmappable.
 *
 * Lineage note (CLAUDE.md): this is a post-synthesis STRUCTURING step over
 * already-generated findings, like entity extraction — not a research or
 * skeptic/validation stage — so running it on Claude does not collapse lineage.
 */

import Anthropic from '@anthropic-ai/sdk';
import { createServerSupabaseClient } from '@/lib/supabase';
import { slugify } from '@/lib/slugify';
import type { AgentFinding, SourceReference } from './types';
type FindingWithId = AgentFinding & { id?: string };
import {
  deriveEdgeConfidence,
  resolveEpistemicStatus,
  decideEdgeDisposition,
  type EpistemicStatus,
  type EdgeEvidence,
} from '@/lib/graph/edge-provenance';
import { verifyEdges, type VerifyCandidate } from '@/lib/graph/edge-verifier';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

// ── Allowed relationship vocabularies (edge-table CHECK constraints) ──────────
// These MUST match the DB constraints exactly, or inserts are rejected.
export const PERSON_PERSON = [
  'colleague', 'mentor', 'collaborator', 'interviewed', 'endorsed', 'criticized',
  'debated', 'associated', 'funded', 'employed', 'family', 'co_appeared',
  'influenced', 'contradicted', 'succeeded', 'investigated',
] as const;
export const PERSON_INSTITUTION = [
  'employed', 'director', 'founded', 'member', 'fellow', 'student', 'professor',
  'consultant', 'funded_by', 'investigated_by', 'investigated', 'testified_before',
  'whistleblew', 'recruited_by', 'affiliated', 'critic', 'donor', 'board_member',
  'curator', 'suppressed_by', 'classified_by',
] as const;
export const INSTITUTION_INSTITUTION = [
  'parent', 'funded', 'front_for', 'collaborated', 'oversight', 'spun_off',
  'merged_into', 'competed', 'investigated', 'succeeded', 'affiliated', 'classified_program',
] as const;

// Common free-text phrasings → the nearest allowed token, as a safety net when
// the model doesn't return an exact token. Normalized form (see normalize()).
const SYNONYMS: Record<string, string> = {
  collaborated: 'collaborator', collaborated_with: 'collaborator', worked_with: 'collaborator',
  mentored: 'mentor', mentor_of: 'mentor', teacher_of: 'mentor', advised: 'mentor',
  student_of: 'student', studied_under: 'student', protege_of: 'student',
  employed_by: 'employed', worked_for: 'employed', works_for: 'employed', hired_by: 'employed',
  financed: 'funded', bankrolled: 'funded', funded_by: 'funded',
  member_of: 'member', belonged_to: 'member', joined: 'member',
  founder_of: 'founded', co_founded: 'founded', cofounded: 'founded', established: 'founded',
  director_of: 'director', led: 'director', headed: 'director', ran: 'director',
  professor_at: 'professor', taught_at: 'professor', lectured_at: 'professor',
  critic_of: 'criticized', opposed: 'criticized', attacked: 'criticized', denounced: 'criticized',
  supported: 'endorsed', praised: 'endorsed', championed: 'endorsed',
  debated_with: 'debated', disputed_with: 'debated',
  inspired: 'influenced', shaped: 'influenced', influenced_by: 'influenced',
  disagreed_with: 'contradicted', refuted: 'contradicted', rebutted: 'contradicted',
  successor_of: 'succeeded', succeeded_by: 'succeeded',
  investigated_by: 'investigated', probed: 'investigated', examined: 'investigated',
  linked_to: 'associated', connected_to: 'associated', related_to: 'associated',
  associated_with: 'associated', affiliated_with: 'affiliated', affiliation: 'affiliated',
  relative_of: 'family', married_to: 'family', father_of: 'family', son_of: 'family',
  daughter_of: 'family', sibling_of: 'family', brother_of: 'family', sister_of: 'family',
  appeared_with: 'co_appeared', co_appeared_with: 'co_appeared',
  parent_company: 'parent', parent_of: 'parent', subsidiary_of: 'parent', owns: 'parent',
  merged_with: 'merged_into', merged: 'merged_into', absorbed: 'merged_into',
  spinoff: 'spun_off', spun_off_from: 'spun_off', spinoff_of: 'spun_off',
  oversaw: 'oversight', regulated: 'oversight', supervised: 'oversight',
  competitor_of: 'competed', rival_of: 'competed', competed_with: 'competed',
  front_organization: 'front_for', cover_for: 'front_for',
  whistleblower: 'whistleblew', whistleblew_on: 'whistleblew',
  testified: 'testified_before', testified_to: 'testified_before',
  recruited: 'recruited_by', recruited_into: 'recruited_by',
  consultant_for: 'consultant', consulted_for: 'consultant',
  donated_to: 'donor', donor_to: 'donor',
  board: 'board_member', sits_on_board: 'board_member', board_of: 'board_member',
  suppressed: 'suppressed_by', suppressed_by_: 'suppressed_by',
  classified: 'classified_by', classified_by_: 'classified_by',
  fellow_at: 'fellow', fellow_of: 'fellow',
};

export function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[\s-]+/g, '_')
    .replace(/[^a-z_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

/** Map a model-proposed type to an allowed token for this pair, or null. */
export function resolveType(raw: string, vocab: readonly string[]): string | null {
  const n = normalize(raw);
  if (vocab.includes(n)) return n;
  const syn = SYNONYMS[n];
  if (syn && vocab.includes(syn)) return syn;
  // Try stripping a trailing preposition (e.g. "funded_by" → "funded").
  const stripped = n.replace(/_(with|by|of|to|in|at|for|from|on)$/, '');
  if (vocab.includes(stripped)) return stripped;
  if (SYNONYMS[stripped] && vocab.includes(SYNONYMS[stripped])) return SYNONYMS[stripped];
  return null;
}

interface ProposedRelationship {
  subject: string;
  object: string;
  relationship_type: string;
  epistemic_status: EpistemicStatus;
  supporting_quote: string;
}

type EntityType = 'person' | 'institution';
interface ResolvedEntity {
  id: string;
  type: EntityType;
  name: string;
  died_date: string | null;
}

export interface RelationshipExtractionResult {
  proposed: number;
  auto_approved: number;
  queued: number;
  skipped: number;
  errors: string[];
}

const SYSTEM = `You are a relationship extraction specialist for an evidence-index research platform.
Given research findings and a typed list of entities already identified in them, identify the RELATIONSHIPS between those entities that the findings actually support.
Be conservative — only propose a relationship if the findings explicitly support it. Never invent ties.
You MUST choose relationship_type from the allowed vocabulary for the pair's types. Return ONLY valid JSON, no prose, no text after the closing brace.`;

function buildPrompt(topic: string, entities: ResolvedEntity[], findings: FindingWithId[]): string {
  const sampleFindings = findings
    .slice(0, 40)
    .map((f) => `[${f.agent_id}] ${(f.raw_excerpts?.[0] ?? f.claim_text ?? '').slice(0, 300)}`)
    .join('\n');

  const entityList = entities.map((e) => `- ${e.name} [${e.type}]`).join('\n');

  return `Topic: "${topic}"

Entities already identified (use these names EXACTLY; each is tagged [person] or [institution]):
${entityList}

Findings:
${sampleFindings}

Identify the relationships BETWEEN the listed entities that these findings support.

Choose relationship_type ONLY from the vocabulary that matches the pair's types:
- person → person: ${PERSON_PERSON.join(', ')}
- person → institution: ${PERSON_INSTITUTION.join(', ')}
- institution → institution: ${INSTITUTION_INSTITUTION.join(', ')}

Return this JSON and NOTHING after it:
{
  "relationships": [
    {
      "subject": "entity name, exactly as listed",
      "object": "entity name, exactly as listed",
      "relationship_type": "one token from the matching vocabulary above",
      "epistemic_status": "documented | suspected | disputed",
      "supporting_quote": "a short phrase from the findings that supports this"
    }
  ]
}

Rules:
- Both subject and object MUST be on the list above.
- relationship_type MUST be exactly one token from the correct vocabulary for the pair's types.
- For person→institution, put the person as subject and the institution as object.
- epistemic_status: "documented" = findings state it as fact; "suspected" = alleged/reported; "disputed" = sources conflict.
- Do NOT output a confidence number. Do NOT fabricate a tie or quote.
- Return {"relationships": []} if nothing qualifies.`;
}

/** Extract the first balanced JSON object, tolerating trailing text/fences. */
function parseRelationships(text: string): ProposedRelationship[] {
  let cleaned = text.replace(/^```json\n?/, '').replace(/^```\n?/, '').trim();
  const start = cleaned.indexOf('{');
  if (start === -1) return [];
  // Walk braces to find the matching close, ignoring braces inside strings.
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (esc) { esc = false; continue; }
    if (c === '\\') { esc = true; continue; }
    if (c === '"') inStr = !inStr;
    else if (!inStr && c === '{') depth++;
    else if (!inStr && c === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end === -1) return [];
  const obj = JSON.parse(cleaned.slice(start, end + 1));
  return (obj.relationships ?? []) as ProposedRelationship[];
}

// Particles and honorifics that aren't distinctive enough to identify a person
// on their own — never match an entity on just these.
const NAME_STOPWORDS = new Set([
  'van', 'von', 'der', 'den', 'del', 'della', 'di', 'da', 'de', 'la', 'le', 'du',
  'the', 'and', 'of', 'dr', 'mr', 'mrs', 'ms', 'sir', 'jr', 'sr', 'st', 'saint',
]);

/**
 * Distinctive lowercase tokens from an entity name — surnames and given names of
 * three or more letters, minus particles/honorifics. Findings routinely refer to
 * a person by surname only ("Jessup" for "Morris K. Jessup"), so matching on the
 * full name alone misses the evidence that actually supports the edge. These
 * tokens let us spot the entity in a finding even when the full name never
 * appears verbatim.
 */
export function nameTokens(name: string): string[] {
  return [...new Set(
    name
      .toLowerCase()
      .replace(/[^a-z\s'-]/g, ' ')
      .split(/\s+/)
      .map((t) => t.replace(/['-]/g, ''))
      .filter((t) => t.length >= 3 && !NAME_STOPWORDS.has(t)),
  )];
}

/**
 * Does this (lowercased) finding text refer to the entity? Full-name substring
 * first; otherwise any distinctive token on a word boundary — "\bford\b" so
 * "Ford" doesn't match inside "Stanford". Over-matching is acceptable here: the
 * independent verifier reads the quotes and rejects any edge the evidence
 * doesn't actually support, so this stage optimizes for recall of real evidence.
 */
export function findingMentionsEntity(
  haystack: string,
  fullNameLower: string,
  tokens: string[],
): boolean {
  if (fullNameLower && haystack.includes(fullNameLower)) return true;
  return tokens.some((t) => new RegExp(`\\b${t}\\b`).test(haystack));
}

function gatherEvidence(
  subjectName: string,
  objectName: string,
  findings: FindingWithId[],
  fallbackQuote: string,
): { evidence: EdgeEvidence[]; sources: SourceReference[] } {
  const subjFull = subjectName.toLowerCase();
  const objFull = objectName.toLowerCase();
  const subjTokens = nameTokens(subjectName);
  const objTokens = nameTokens(objectName);
  const evidence: EdgeEvidence[] = [];
  const sources: SourceReference[] = [];

  for (const f of findings) {
    const parts = [f.claim_text, ...(f.raw_excerpts ?? [])].filter(Boolean) as string[];
    const haystack = parts.join(' ').toLowerCase();
    if (
      !findingMentionsEntity(haystack, subjFull, subjTokens) ||
      !findingMentionsEntity(haystack, objFull, objTokens)
    ) continue;

    // Prefer the single excerpt that names both entities, so the stored quote is
    // the actual proof — not an unrelated excerpt that happened to ride along.
    const both = parts.find((p) => {
      const h = p.toLowerCase();
      return findingMentionsEntity(h, subjFull, subjTokens) && findingMentionsEntity(h, objFull, objTokens);
    });
    const quote = (both ?? f.raw_excerpts?.[0] ?? f.claim_text ?? fallbackQuote).slice(0, 500);
    const findingId = f.id ?? null;
    const findingSources = f.sources ?? [];
    if (findingSources.length === 0) {
      evidence.push({ finding_id: findingId, source_url: null, quote });
      continue;
    }
    for (const s of findingSources) {
      evidence.push({ finding_id: findingId, source_url: s.url ?? null, quote });
      sources.push(s);
    }
  }
  return { evidence, sources };
}

async function resolveEntities(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  names: string[],
): Promise<Map<string, ResolvedEntity>> {
  const map = new Map<string, ResolvedEntity>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (map.has(key)) continue;
    const slug = slugify(name);
    const { data: bySlugP } = await supabase.from('people').select('id, died_date').eq('slug', slug).limit(1);
    const { data: byNameP } = bySlugP?.[0]
      ? { data: bySlugP }
      : await supabase.from('people').select('id, died_date').ilike('full_name', name).limit(1);
    if (byNameP?.[0]) {
      map.set(key, { id: byNameP[0].id, type: 'person', name, died_date: byNameP[0].died_date ?? null });
      continue;
    }
    const { data: bySlugI } = await supabase.from('institutions').select('id').eq('slug', slug).limit(1);
    const { data: byNameI } = bySlugI?.[0]
      ? { data: bySlugI }
      : await supabase.from('institutions').select('id').ilike('name', name).limit(1);
    if (byNameI?.[0]) {
      map.set(key, { id: byNameI[0].id, type: 'institution', name, died_date: null });
    }
  }
  return map;
}

async function edgeExists(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  table: string,
  keyCols: Record<string, string>,
): Promise<boolean> {
  let q = supabase.from(table).select('id', { head: true, count: 'exact' });
  for (const [col, val] of Object.entries(keyCols)) q = q.eq(col, val);
  const { count } = await q;
  return (count ?? 0) > 0;
}

export async function extractAndQueueRelationships(
  sessionId: string,
  topic: string,
  entityNames: string[],
  findings: FindingWithId[],
): Promise<RelationshipExtractionResult> {
  const result: RelationshipExtractionResult = {
    proposed: 0, auto_approved: 0, queued: 0, skipped: 0, errors: [],
  };

  const names = entityNames.filter((n) => n && n.trim());
  if (names.length < 2) return result;

  const supabase = createServerSupabaseClient();

  // Resolve entity types up front so we know which vocabulary applies and can
  // tell the model each entity's type.
  const resolved = await resolveEntities(supabase, names);
  const entities = [...resolved.values()];
  if (entities.length < 2) return result;

  let proposals: ProposedRelationship[];
  try {
    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      temperature: 0.1,
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(topic, entities, findings) }],
    });
    const text = message.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('');
    proposals = parseRelationships(text);
  } catch (err) {
    result.errors.push(`Relationship extraction failed: ${err instanceof Error ? err.message : String(err)}`);
    return result;
  }

  const now = new Date().toISOString();

  // ── Pass 1: resolve + validate each proposal into a candidate edge ──────────
  interface Prepared {
    rel: ProposedRelationship;
    subject: ResolvedEntity;
    object: ResolvedEntity;
    relType: string;
    sameType: boolean;
    evidence: EdgeEvidence[];
    sources: SourceReference[];
    distinctUrls: Set<string>;
    status: EpistemicStatus;
  }
  const prepared: Prepared[] = [];
  for (const rel of proposals) {
    if (!rel.subject || !rel.object || !rel.relationship_type) { result.skipped++; continue; }
    const subject = resolved.get(rel.subject.toLowerCase());
    const object = resolved.get(rel.object.toLowerCase());
    if (!subject || !object || subject.id === object.id) { result.skipped++; continue; }

    let vocab: readonly string[];
    if (subject.type === 'person' && object.type === 'person') vocab = PERSON_PERSON;
    else if (subject.type === 'institution' && object.type === 'institution') vocab = INSTITUTION_INSTITUTION;
    else vocab = PERSON_INSTITUTION;
    const relType = resolveType(rel.relationship_type, vocab);
    if (!relType) { result.skipped++; continue; }

    const { evidence, sources } = gatherEvidence(subject.name, object.name, findings, rel.supporting_quote);
    const distinctUrls = new Set(sources.map((s) => (s.url ?? '').trim().toLowerCase()).filter(Boolean));
    const status = resolveEpistemicStatus(
      ['documented', 'suspected', 'disputed'].includes(rel.epistemic_status) ? rel.epistemic_status : 'suspected',
      distinctUrls.size,
    );
    prepared.push({ rel, subject, object, relType, sameType: subject.type === object.type, evidence, sources, distinctUrls, status });
  }

  // ── Pass 2: independent cross-family verification (Gemini) ──────────────────
  // An edge auto-approves only if the verifier confirms it against its evidence.
  // If verification itself fails, every edge is treated as unverified (queued),
  // never silently auto-approved.
  const candidates: VerifyCandidate[] = prepared.map((p) => ({
    subject: p.subject.name, subject_type: p.subject.type,
    relationship_type: p.relType,
    object: p.object.name, object_type: p.object.type,
    epistemic_status: p.status,
    evidence_quotes: p.evidence.map((e) => e.quote).slice(0, 6),
  }));
  let verdicts;
  try {
    verdicts = await verifyEdges(topic, candidates);
  } catch (err) {
    result.errors.push(`Verification failed (edges left for review): ${err instanceof Error ? err.message : String(err)}`);
    verdicts = candidates.map(() => ({ verdict: 'reject' as const, status: null, reason: 'verifier error' }));
  }

  // ── Pass 3: dispose + insert ────────────────────────────────────────────────
  for (let i = 0; i < prepared.length; i++) {
    const p = prepared[i];
    const v = verdicts[i] ?? { verdict: 'reject' as const, status: null, reason: 'no verdict' };
    try {
      // Reject: the verifier couldn't support it — don't create the edge at all.
      if (v.verdict === 'reject') { result.skipped++; continue; }

      // Flip: verifier says the direction is reversed. Only valid same-type.
      let subj = p.subject, obj = p.object;
      if (v.verdict === 'flip') {
        if (!p.sameType) { result.skipped++; continue; }
        [subj, obj] = [obj, subj];
      }
      const verified = v.verdict === 'confirm' || v.verdict === 'flip';

      // Final status = verifier's judgment, then the single-source floor.
      const status = resolveEpistemicStatus(v.status ?? p.status, p.distinctUrls.size);
      const involvesLivingPrivateIndividual =
        (subj.type === 'person' && !subj.died_date) || (obj.type === 'person' && !obj.died_date);
      const disposition = decideEdgeDisposition({ epistemic_status: status, involvesLivingPrivateIndividual, verified });
      const confidence = deriveEdgeConfidence(p.sources);

      const provenance = {
        evidence: p.evidence,
        evidence_urls: [...p.distinctUrls],
        epistemic_status: status,
        confidence,
        review_state: disposition.review_state,
        auto_approved: disposition.auto_approved,
        proposed_by: sessionId,
        reviewed_by: disposition.auto_approved ? 'gemini-verify' : null,
        reviewed_at: disposition.auto_approved ? now : null,
        description: (p.rel.supporting_quote ?? '').slice(0, 500) || null,
      };

      let table: string;
      let keyCols: Record<string, string>;
      let row: Record<string, unknown>;
      if (subj.type === 'person' && obj.type === 'person') {
        table = 'people_relationships';
        keyCols = { person_a_id: subj.id, person_b_id: obj.id, relationship_type: p.relType };
        row = { person_a_id: subj.id, person_b_id: obj.id, relationship_type: p.relType, ...provenance };
      } else if (subj.type === 'institution' && obj.type === 'institution') {
        table = 'institution_relationships';
        keyCols = { institution_a_id: subj.id, institution_b_id: obj.id, relationship_type: p.relType };
        row = { institution_a_id: subj.id, institution_b_id: obj.id, relationship_type: p.relType, ...provenance };
      } else {
        const personE = subj.type === 'person' ? subj : obj;
        const instE = subj.type === 'institution' ? subj : obj;
        table = 'people_institutions';
        keyCols = { person_id: personE.id, institution_id: instE.id, relationship: p.relType };
        row = { person_id: personE.id, institution_id: instE.id, relationship: p.relType, ...provenance };
      }

      if (await edgeExists(supabase, table, keyCols)) { result.skipped++; continue; }
      const { error } = await supabase.from(table).insert(row);
      if (error) { result.errors.push(`Edge ${subj.name} -> ${obj.name}: ${error.message}`); continue; }
      result.proposed++;
      if (disposition.auto_approved) result.auto_approved++;
      else result.queued++;
    } catch (err) {
      result.errors.push(`Edge "${p.rel.subject} -> ${p.rel.object}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log(
    `[relationship-extractor] Session ${sessionId}: ` +
    `${result.proposed} proposed (${result.auto_approved} auto-approved, ${result.queued} queued), ${result.skipped} skipped`,
  );
  return result;
}
