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
 * Lineage note (CLAUDE.md): this is a post-synthesis STRUCTURING step over
 * already-generated findings, like entity extraction — not a research or
 * skeptic/validation stage — so running it on Claude does not collapse lineage.
 */

import Anthropic from '@anthropic-ai/sdk';
import { createServerSupabaseClient } from '@/lib/supabase';
import { slugify } from '@/lib/slugify';
import type { AgentFinding, SourceReference } from './types';
/** Findings as loaded from storage carry a row id; evidence links back to it. */
type FindingWithId = AgentFinding & { id?: string };
import {
  deriveEdgeConfidence,
  resolveEpistemicStatus,
  decideEdgeDisposition,
  type EpistemicStatus,
  type EdgeEvidence,
} from '@/lib/graph/edge-provenance';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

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
  /** people only; null = living (drives the defamation hard stop) */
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
Given research findings and a list of entities already identified in them, identify the RELATIONSHIPS between those entities that the findings actually support.
Be conservative — only propose a relationship if the findings explicitly support it. Never invent ties.
Return ONLY valid JSON, no prose.`;

function buildPrompt(
  topic: string,
  entities: string[],
  findings: FindingWithId[],
): string {
  const sampleFindings = findings
    .slice(0, 40)
    .map((f) => {
      const excerpt = (f.raw_excerpts?.[0] ?? f.claim_text ?? '').slice(0, 300);
      return `[${f.agent_id}] ${excerpt}`;
    })
    .join('\n');

  return `Topic: "${topic}"

Entities already identified (use these names EXACTLY as written):
${entities.map((e) => `- ${e}`).join('\n')}

Findings:
${sampleFindings}

Identify the relationships BETWEEN the listed entities that these findings support.

Return this JSON:
{
  "relationships": [
    {
      "subject": "entity name, exactly as listed above",
      "object": "entity name, exactly as listed above",
      "relationship_type": "short phrase: e.g. 'collaborated with', 'funded', 'employed by', 'member of', 'mentored', 'opposed', 'succeeded'",
      "epistemic_status": "one of: documented | suspected | disputed",
      "supporting_quote": "a short phrase or claim from the findings that supports this relationship"
    }
  ]
}

Rules:
- Only propose relationships between two entities BOTH on the list above.
- Use entity names exactly as listed; do not introduce new names.
- epistemic_status:
  - "documented": the findings state the tie as established fact
  - "suspected": the findings report it as alleged, claimed, or rumored
  - "disputed": sources conflict on whether the tie exists
- Do NOT output a confidence number. Do NOT fabricate a tie or a quote.
- Return an empty array if the findings support no relationships between the listed entities.`;
}

/** Collect the sources from findings that mention BOTH endpoints by name. */
function gatherEvidence(
  subjectName: string,
  objectName: string,
  findings: FindingWithId[],
  fallbackQuote: string,
): { evidence: EdgeEvidence[]; sources: SourceReference[] } {
  const subj = subjectName.toLowerCase();
  const obj = objectName.toLowerCase();
  const evidence: EdgeEvidence[] = [];
  const sources: SourceReference[] = [];

  for (const f of findings) {
    const haystack = [f.claim_text, ...(f.raw_excerpts ?? [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(subj) || !haystack.includes(obj)) continue;

    const quote = (f.raw_excerpts?.[0] ?? f.claim_text ?? fallbackQuote).slice(0, 500);
    const findingId = f.id ?? null;
    const findingSources = f.sources ?? [];
    if (findingSources.length === 0) {
      // Supported by a finding but no attached source — record the quote, no URL.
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

async function resolveEntity(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  name: string,
): Promise<ResolvedEntity | null> {
  const slug = slugify(name);
  // People first (they carry died_date for the hard stop), then institutions.
  const { data: bySlugP } = await supabase
    .from('people')
    .select('id, died_date')
    .eq('slug', slug)
    .limit(1);
  const { data: byNameP } = bySlugP?.[0]
    ? { data: bySlugP }
    : await supabase.from('people').select('id, died_date').ilike('full_name', name).limit(1);
  if (byNameP?.[0]) {
    return { id: byNameP[0].id, type: 'person', name, died_date: byNameP[0].died_date ?? null };
  }

  const { data: bySlugI } = await supabase
    .from('institutions')
    .select('id')
    .eq('slug', slug)
    .limit(1);
  const { data: byNameI } = bySlugI?.[0]
    ? { data: bySlugI }
    : await supabase.from('institutions').select('id').ilike('name', name).limit(1);
  if (byNameI?.[0]) {
    return { id: byNameI[0].id, type: 'institution', name, died_date: null };
  }
  return null;
}

/** Does a row already exist for this edge? (don't clobber human-approved edges) */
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
    proposed: 0,
    auto_approved: 0,
    queued: 0,
    skipped: 0,
    errors: [],
  };

  const names = entityNames.filter((n) => n && n.trim());
  if (names.length < 2) return result; // nothing to relate

  let proposals: ProposedRelationship[];
  try {
    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      temperature: 0.1,
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(topic, names, findings) }],
    });
    const text = message.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('');
    const cleaned = text.replace(/^```json\n?/, '').replace(/\n?```$/, '').trim();
    proposals = (JSON.parse(cleaned).relationships ?? []) as ProposedRelationship[];
  } catch (err) {
    result.errors.push(`Relationship extraction failed: ${err instanceof Error ? err.message : String(err)}`);
    return result;
  }

  const supabase = createServerSupabaseClient();
  const now = new Date().toISOString();

  for (const rel of proposals) {
    try {
      if (!rel.subject || !rel.object || !rel.relationship_type) {
        result.skipped++;
        continue;
      }
      const subject = await resolveEntity(supabase, rel.subject);
      const object = await resolveEntity(supabase, rel.object);
      if (!subject || !object || subject.id === object.id) {
        result.skipped++;
        continue;
      }

      const { evidence, sources } = gatherEvidence(subject.name, object.name, findings, rel.supporting_quote);
      const distinctUrls = new Set(sources.map((s) => (s.url ?? '').trim().toLowerCase()).filter(Boolean));
      const confidence = deriveEdgeConfidence(sources);
      const status = resolveEpistemicStatus(
        ['documented', 'suspected', 'disputed'].includes(rel.epistemic_status) ? rel.epistemic_status : 'suspected',
        distinctUrls.size,
      );
      const involvesLivingPrivateIndividual =
        (subject.type === 'person' && !subject.died_date) ||
        (object.type === 'person' && !object.died_date);

      const disposition = decideEdgeDisposition({
        epistemic_status: status,
        confidence,
        involvesLivingPrivateIndividual,
      });

      const provenance = {
        evidence,
        evidence_urls: [...distinctUrls],
        epistemic_status: status,
        confidence,
        review_state: disposition.review_state,
        auto_approved: disposition.auto_approved,
        proposed_by: sessionId,
        reviewed_by: disposition.auto_approved ? 'auto' : null,
        reviewed_at: disposition.auto_approved ? now : null,
        description: (rel.supporting_quote ?? '').slice(0, 500) || null,
      };

      // Route to the right edge table by endpoint types, and don't clobber an
      // edge that already exists (it may be human-approved).
      let table: string;
      let keyCols: Record<string, string>;
      let row: Record<string, unknown>;
      if (subject.type === 'person' && object.type === 'person') {
        table = 'people_relationships';
        keyCols = { person_a_id: subject.id, person_b_id: object.id, relationship_type: rel.relationship_type };
        row = { person_a_id: subject.id, person_b_id: object.id, relationship_type: rel.relationship_type, ...provenance };
      } else if (subject.type === 'institution' && object.type === 'institution') {
        table = 'institution_relationships';
        keyCols = { institution_a_id: subject.id, institution_b_id: object.id, relationship_type: rel.relationship_type };
        row = { institution_a_id: subject.id, institution_b_id: object.id, relationship_type: rel.relationship_type, ...provenance };
      } else {
        // person <-> institution (either order) -> people_institutions
        const personE = subject.type === 'person' ? subject : object;
        const instE = subject.type === 'institution' ? subject : object;
        table = 'people_institutions';
        keyCols = { person_id: personE.id, institution_id: instE.id, relationship: rel.relationship_type };
        row = { person_id: personE.id, institution_id: instE.id, relationship: rel.relationship_type, ...provenance };
      }

      if (await edgeExists(supabase, table, keyCols)) {
        result.skipped++;
        continue;
      }

      const { error } = await supabase.from(table).insert(row);
      if (error) {
        result.errors.push(`Edge ${rel.subject} -> ${rel.object}: ${error.message}`);
        continue;
      }
      result.proposed++;
      if (disposition.auto_approved) result.auto_approved++;
      else result.queued++;
    } catch (err) {
      result.errors.push(`Edge "${rel.subject} -> ${rel.object}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log(
    `[relationship-extractor] Session ${sessionId}: ` +
    `${result.proposed} proposed (${result.auto_approved} auto-approved, ${result.queued} queued), ${result.skipped} skipped`,
  );

  return result;
}
