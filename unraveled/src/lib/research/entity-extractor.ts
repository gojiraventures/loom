/**
 * Phase 8 — Entity Extraction
 *
 * After synthesis, asks Claude to extract named people and institutions
 * from the research findings. Creates bare-bones `needs_review` records
 * in the people / institutions tables so a human can review and accept them.
 *
 * Existing records (matched by slug or name) are linked but not duplicated.
 */

import Anthropic from '@anthropic-ai/sdk';
import { createServerSupabaseClient } from '@/lib/supabase';
import { slugify } from '@/lib/slugify';
import { verifyEntities, disambiguateMatch, type EntityCandidate } from '@/lib/graph/entity-verifier';
import type { AgentFinding, SynthesizedOutput } from './types';

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY! });

export interface ExtractedDiscourseEntry {
  sentiment: 'positive' | 'negative' | 'mixed';
  claim: string;
  claim_source: string;
  claim_source_url?: string | null;
  response_summary?: string | null;
  response_source?: string | null;
  response_source_url?: string | null;
}

export interface ExtractedPerson {
  name: string;
  role_in_topic: string;       // "researcher", "whistleblower", "critic", etc.
  credibility_tier: string;    // our tier vocab
  relationship_to_topic: string; // short description of why they matter
  confidence: number;          // 0–1
  public_discourse?: ExtractedDiscourseEntry[];
}

export interface ExtractedInstitution {
  name: string;
  institution_type: string;    // our type vocab
  role_in_topic: string;       // "suppressor", "researcher", "custodian", etc.
  relationship_to_topic: string;
  confidence: number;
}

export interface ExtractionResult {
  people: ExtractedPerson[];
  institutions: ExtractedInstitution[];
  created_people: number;
  linked_people: number;
  created_institutions: number;
  linked_institutions: number;
  auto_approved?: number; // confirmed by cross-family verifier -> advanced to draft
  flagged?: number;       // rejected/held by verifier -> stay needs_review
  errors: string[];
}

const SYSTEM = `You are an entity extraction specialist for an evidence-index research platform.
Given research findings about a topic, extract all named people and institutions that are directly relevant.
Be conservative — only include entities explicitly mentioned in the findings, not speculative ones.
Return ONLY valid JSON, no prose.`;

function buildPrompt(topic: string, output: SynthesizedOutput, findings: AgentFinding[]): string {
  // Sample up to 30 findings to keep the prompt manageable
  const sampleFindings = findings
    .slice(0, 30)
    .map((f) => `[${f.agent_id}] ${f.claim_text}`)
    .join('\n');

  const summaryText = [
    output.executive_summary,
    output.key_findings?.map((k) => k.finding).join('\n'),
    output.advocate_case,
    output.skeptic_case,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 4000); // cap to avoid huge prompts

  return `Topic: "${topic}"

Research summary:
${summaryText}

Sample findings:
${sampleFindings}

Extract all named people and institutions that are directly relevant to this topic.

Return this JSON:
{
  "people": [
    {
      "name": "full name as mentioned",
      "role_in_topic": "one short phrase — e.g. 'archaeologist who disputed mainstream dating'",
      "credibility_tier": "one of: academic|journalist|independent_researcher|whistleblower|public_figure|historical_figure|witness|unclassified — describes the person's primary professional role, never editorial judgment",
      "relationship_to_topic": "1-2 sentence explanation of their relevance",
      "confidence": 0.9,
      "public_discourse": [
        {
          "sentiment": "one of: positive|negative|mixed",
          "claim": "specific, attributed public claim about this person — not a vague characterisation",
          "claim_source": "publication, named individual, institution, or identifiable community",
          "claim_source_url": null,
          "response_summary": "if the person has publicly responded to this claim, summarize their stated position — or null",
          "response_source": "where the person made their response — or null",
          "response_source_url": null
        }
      ]
    }
  ],
  "institutions": [
    {
      "name": "institution name as mentioned",
      "institution_type": "one of: museum|university|government_agency|military|intelligence|religious|secret_society|think_tank|research_institute|foundation|media_org|corporation|ngo|professional_society|library_archive|observatory|archaeological_org|medical|other",
      "role_in_topic": "one of: custodian|researcher|suppressor|classifier|publisher|funder|investigator|debunker|gatekeeper|related",
      "relationship_to_topic": "1-2 sentence explanation",
      "confidence": 0.8
    }
  ]
}

Rules:
- Only include entities explicitly named in the research, not implied or speculative
- Minimum confidence 0.6 to include
- Skip entities that are clearly mythological/fictional (e.g. "Noah", "Gilgamesh")
- Do not include individual researchers unless they are prominent named figures
- "people" is for single named individuals only. Author groups and teams ("Morishima et al.", "the ScanPyramids team", "researchers at X") are never people; if the group is a named project or organisation, list it under institutions instead
- Return empty arrays if nothing qualifies
- For public_discourse: only include claims documented in public sources — do not generate from your own assessment. If you cannot find sourced claims, return an empty array. Do not fabricate discourse entries.
- credibility_tier describes role, not reputation — never use "controversial" or any editorial judgment`;
}

// people_topics.role has a DB check constraint far narrower than the free-text
// phrase the prompt asks Claude for ("archaeologist who disputed..."), so most
// extracted roles get silently rejected — Supabase upsert() doesn't throw, and
// the caller never checked the error. Retry once with a known-safe fallback so
// the link is never silently dropped, and only surface an error if that fails too.
async function linkPersonToTopic(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  personId: string,
  topicId: string,
  role: string,
  context: string | null,
  errors: string[],
): Promise<void> {
  const { error } = await supabase.from('people_topics').upsert(
    { person_id: personId, topic_id: topicId, role, context },
    { onConflict: 'person_id,topic_id,role', ignoreDuplicates: true },
  );
  if (!error) return;
  const { error: retryError } = await supabase.from('people_topics').upsert(
    { person_id: personId, topic_id: topicId, role: 'related', context },
    { onConflict: 'person_id,topic_id,role', ignoreDuplicates: true },
  );
  if (retryError) {
    errors.push(`Failed to link person ${personId} to topic: ${retryError.message}`);
  }
}

// Names containing parentheses or commas (e.g. "Pyramid of Kukulcan (El
// Castillo)...") corrupt a raw `.or('slug.eq.X,name.ilike.Y')` filter string —
// PostgREST treats those characters as filter syntax, not literal value
// content — so the lookup silently misses an existing row and a duplicate
// gets created. Two separate filter-builder queries avoid the injection risk.
// Same defensive pattern as linkPersonToTopic — institution_topics.role
// matches its prompt vocabulary today, but this costs nothing and guards
// against future prompt drift silently dropping a link again.
async function linkInstitutionToTopic(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  institutionId: string,
  topicId: string,
  role: string,
  context: string | null,
  errors: string[],
): Promise<void> {
  const { error } = await supabase.from('institution_topics').upsert(
    { institution_id: institutionId, topic_id: topicId, role, context },
    { onConflict: 'institution_id,topic_id,role', ignoreDuplicates: true },
  );
  if (!error) return;
  const { error: retryError } = await supabase.from('institution_topics').upsert(
    { institution_id: institutionId, topic_id: topicId, role: 'related', context },
    { onConflict: 'institution_id,topic_id,role', ignoreDuplicates: true },
  );
  if (retryError) {
    errors.push(`Failed to link institution ${institutionId} to topic: ${retryError.message}`);
  }
}

async function findExistingByslugOrName(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  table: 'people' | 'institutions',
  nameColumn: 'full_name' | 'name',
  slug: string,
  name: string,
): Promise<{ id: string; slug: string | null; status: string | null; short_bio: string | null } | null> {
  // .limit(1) instead of .maybeSingle() — a handful of names already have
  // pre-existing duplicate rows, and .maybeSingle() errors (rather than picking
  // one) when more than one row matches, which would just create a 3rd duplicate.
  // short_bio is pulled so the disambiguation guard can compare field/occupation.
  type Row = { id: string; slug: string | null; status: string | null; short_bio: string | null };
  const cols = 'id, slug, status, short_bio';
  const { data: bySlug } = await supabase.from(table).select(cols).eq('slug', slug).limit(1);
  if (bySlug?.[0]) return bySlug[0] as Row;
  const { data: byName } = await supabase.from(table).select(cols).ilike(nameColumn, name).limit(1);
  return (byName?.[0] as Row) ?? null;
}

/** Find a free slug by appending -2, -3… so a disambiguated (same-name but
 *  different) entity never collides with the record it was distinguished from. */
async function uniqueSlug(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  table: 'people' | 'institutions',
  baseSlug: string,
): Promise<string> {
  for (let n = 2; n <= 20; n++) {
    const candidate = `${baseSlug}-${n}`;
    const { data } = await supabase.from(table).select('id').eq('slug', candidate).limit(1);
    if (!data?.[0]) return candidate;
  }
  return `${baseSlug}-${Date.now().toString(36)}`;
}

/** Author groups and teams the model sometimes returns as "people". */
const GROUP_NAME_RE = /\bet\.? al\b|\b(team|collaboration|consortium|researchers|scientists|authors|group|members|staff)\b/i;

export function isGroupName(name: string): boolean {
  return GROUP_NAME_RE.test(name);
}

function wikiSlug(name: string): string {
  return name.trim().replace(/\s+/g, '_');
}

function buildExternalUrls(name: string) {
  const slug = wikiSlug(name);
  return {
    // Guessed from the slug and UNVERIFIED — profile pages hide this link until a
    // verification step (Phase 3) confirms it resolves to the right page.
    wikipedia_url: `https://en.wikipedia.org/wiki/${slug}`,
    // Grokipedia (AI-generated encyclopedia) is never used as a source. Phase 0.
    grokipedia_url: null,
  };
}

export async function extractAndQueueEntities(
  sessionId: string,
  topic: string,
  output: SynthesizedOutput,
  findings: AgentFinding[],
  dossierId?: string,
): Promise<ExtractionResult> {
  const result: ExtractionResult = {
    people: [],
    institutions: [],
    created_people: 0,
    linked_people: 0,
    created_institutions: 0,
    linked_institutions: 0,
    errors: [],
  };

  // ── Call Claude ───────────────────────────────────────────────────────────
  let extracted: { people: ExtractedPerson[]; institutions: ExtractedInstitution[] };
  try {
    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      temperature: 0.1,
      system: SYSTEM,
      messages: [{ role: 'user', content: buildPrompt(topic, output, findings) }],
    });

    const text = message.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('');

    const cleaned = text.replace(/^```json\n?/, '').replace(/\n?```$/, '').trim();
    extracted = JSON.parse(cleaned);
  } catch (err) {
    result.errors.push(`Entity extraction failed: ${err instanceof Error ? err.message : String(err)}`);
    return result;
  }

  result.people = extracted.people ?? [];
  result.institutions = extracted.institutions ?? [];

  const supabase = createServerSupabaseClient();

  // Newly-created entities to run through the cross-family verifier below.
  const verifyQueue: { id: string; cand: EntityCandidate }[] = [];

  // ── Process people ────────────────────────────────────────────────────────
  for (const person of result.people) {
    if (!person.name || person.confidence < 0.6) continue;
    if (isGroupName(person.name)) continue;
    try {
      const slug = slugify(person.name);

      // Check if already exists
      const existing = await findExistingByslugOrName(supabase, 'people', 'full_name', slug, person.name);

      let personDbId: string | null = null;

      // Disambiguation guard: a same-name record may be a DIFFERENT real person,
      // so verify before linking (what stops a Göbekli-Tepe "Klaus Schmidt" being
      // attached to the economist's profile). Only link on a confirmed 'same';
      // 'different'/'uncertain' creates a distinct record flagged for human review.
      const sameEntity = existing
        ? (await disambiguateMatch({
            name: person.name,
            existing: { short_bio: existing.short_bio },
            candidate: { role_in_topic: person.role_in_topic, relationship_to_topic: person.relationship_to_topic, topic },
          }))
        : null;

      if (existing && sameEntity?.verdict === 'same') {
        // Confirmed same person — link to this topic via people_topics.
        if (dossierId) {
          await linkPersonToTopic(supabase, existing.id, dossierId, person.role_in_topic, person.relationship_to_topic, result.errors);
        }
        personDbId = existing.id;
        result.linked_people++;
      } else {
        // New person, OR a same-name-but-different/uncertain match. In the latter
        // case use a disambiguated slug and record why, so it never overwrites or
        // links to the wrong existing profile; a human resolves it.
        const disambiguated = !!existing;
        const insertSlug = disambiguated ? await uniqueSlug(supabase, 'people', slug) : slug;
        const notes = disambiguated
          ? `Shares the name of existing person ${existing!.id}, but disambiguation = ${sameEntity?.verdict} (checked by ${sameEntity?.checked_by ?? 'none'}). NOT linked to that profile — needs human disambiguation. From research on "${topic}".`
          : `Auto-extracted from research session on "${topic}". Confidence: ${Math.round(person.confidence * 100)}%`;
        const { data: newPerson, error } = await supabase.from('people').insert({
          slug: insertSlug,
          full_name: person.name,
          short_bio: person.relationship_to_topic,
          credibility_tier: person.credibility_tier ?? 'unclassified',
          key_positions: [person.role_in_topic],
          status: 'needs_review',
          source_session_id: sessionId,
          extraction_notes: notes,
          ...buildExternalUrls(person.name),
        }).select('id').single();
        if (error) {
          result.errors.push(`Failed to create person "${person.name}": ${error.message}`);
        } else {
          personDbId = newPerson?.id ?? null;
          result.created_people++;
          if (personDbId) {
            // A disambiguated same-name record is NOT auto-approved — it stays
            // needs_review for a human. Only genuinely new entities are queued.
            if (!disambiguated) {
              verifyQueue.push({ id: personDbId, cand: { name: person.name, type: 'person', role_in_topic: person.role_in_topic, relationship_to_topic: person.relationship_to_topic, evidence: [person.relationship_to_topic] } });
            }
            if (dossierId) await linkPersonToTopic(supabase, personDbId, dossierId, person.role_in_topic, person.relationship_to_topic, result.errors);
          }
        }
      }

      // Write any public_discourse entries extracted for this person
      if (personDbId && Array.isArray(person.public_discourse)) {
        for (const entry of person.public_discourse) {
          if (!entry.claim || !entry.claim_source || !entry.sentiment) continue;
          await supabase.from('public_discourse').insert({
            person_id: personDbId,
            sentiment: entry.sentiment,
            claim: entry.claim,
            claim_source: entry.claim_source,
            claim_source_url: entry.claim_source_url ?? null,
            response_summary: entry.response_summary ?? null,
            response_source: entry.response_source ?? null,
            response_source_url: entry.response_source_url ?? null,
            extracted_by: 'ai',
          });
        }
      }
    } catch (err) {
      result.errors.push(`Person "${person.name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ── Process institutions ───────────────────────────────────────────────────
  for (const inst of result.institutions) {
    if (!inst.name || inst.confidence < 0.6) continue;
    try {
      const slug = slugify(inst.name);

      const existing = await findExistingByslugOrName(supabase, 'institutions', 'name', slug, inst.name);

      // Disambiguation guard: a same-name institution may be a DIFFERENT body.
      const sameEntity = existing
        ? (await disambiguateMatch({
            name: inst.name,
            existing: { short_bio: existing.short_bio },
            candidate: { role_in_topic: inst.role_in_topic, relationship_to_topic: inst.relationship_to_topic, topic },
          }))
        : null;

      if (existing && sameEntity?.verdict === 'same') {
        if (dossierId) {
          await linkInstitutionToTopic(supabase, existing.id, dossierId, inst.role_in_topic, inst.relationship_to_topic, result.errors);
        }
        result.linked_institutions++;
      } else {
        const disambiguated = !!existing;
        const insertSlug = disambiguated ? await uniqueSlug(supabase, 'institutions', slug) : slug;
        const notes = disambiguated
          ? `Shares the name of existing institution ${existing!.id}, but disambiguation = ${sameEntity?.verdict} (checked by ${sameEntity?.checked_by ?? 'none'}). NOT linked to that profile — needs human disambiguation. From research on "${topic}".`
          : `Auto-extracted from research session on "${topic}". Confidence: ${Math.round(inst.confidence * 100)}%.`;
        const { data: newInstitution, error } = await supabase.from('institutions').insert({
          slug: insertSlug,
          name: inst.name,
          institution_type: inst.institution_type ?? 'other',
          short_bio: inst.relationship_to_topic,
          status: 'needs_review',
          source_session_id: sessionId,
          extraction_notes: notes,
          ...buildExternalUrls(inst.name),
        }).select('id').single();
        if (error) {
          result.errors.push(`Failed to create institution "${inst.name}": ${error.message}`);
        } else {
          result.created_institutions++;
          if (newInstitution?.id) {
            if (!disambiguated) {
              verifyQueue.push({ id: newInstitution.id, cand: { name: inst.name, type: 'institution', role_in_topic: inst.role_in_topic, relationship_to_topic: inst.relationship_to_topic, evidence: [inst.relationship_to_topic] } });
            }
            if (dossierId) await linkInstitutionToTopic(supabase, newInstitution.id, dossierId, inst.role_in_topic, inst.relationship_to_topic, result.errors);
          }
        }
      }
    } catch (err) {
      result.errors.push(`Institution "${inst.name}": ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // ── Cross-family verification → auto-approval ──────────────────────────────
  // The extractor is Claude, so verification runs on a different family
  // (Gemini → Groq → OpenAI). CONFIRMED entities advance to 'draft' with no
  // manual approval; only genuine discrepancies (misID, fabrication, mislabeled
  // group) stay 'needs_review' with the reason recorded.
  if (verifyQueue.length) {
    try {
      const verdicts = await verifyEntities(topic, verifyQueue.map((v) => v.cand));
      for (let i = 0; i < verifyQueue.length; i++) {
        const v = verdicts[i];
        const q = verifyQueue[i];
        const table = q.cand.type === 'person' ? 'people' : 'institutions';
        if (v.verdict === 'confirm' || v.verdict === 'fix') {
          const patch: Record<string, unknown> = { status: 'draft' };
          if (v.verdict === 'fix' && v.corrected_name) {
            patch[q.cand.type === 'person' ? 'full_name' : 'name'] = v.corrected_name;
          }
          await supabase.from(table).update(patch).eq('id', q.id).eq('status', 'needs_review');
          result.auto_approved = (result.auto_approved ?? 0) + 1;
        } else {
          await supabase.from(table)
            .update({ extraction_notes: `Held for review (${v.checked_by ?? 'verifier'}): ${v.reason}`.slice(0, 500) })
            .eq('id', q.id).eq('status', 'needs_review');
          result.flagged = (result.flagged ?? 0) + 1;
        }
      }
    } catch (err) {
      result.errors.push(`Entity verification failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  console.log(
    `[entity-extractor] Session ${sessionId}: ` +
    `+${result.created_people} people, ~${result.linked_people} linked, ` +
    `+${result.created_institutions} institutions, ~${result.linked_institutions} linked; ` +
    `verified: ${result.auto_approved ?? 0} auto-approved, ${result.flagged ?? 0} flagged`,
  );

  return result;
}
