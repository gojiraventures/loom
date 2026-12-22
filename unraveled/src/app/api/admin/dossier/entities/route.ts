import { requireAdmin } from '@/lib/auth';
/**
 * GET  /api/admin/dossier/entities?session_id=...
 *   Returns people and institutions extracted from a research session.
 *   Queries both source_session_id stubs and people_topics/institution_topics links.
 *
 * POST /api/admin/dossier/entities
 *   Body: { type: 'person'|'institution', id: string, action: 'draft'|'publish'|'skip' }
 *   Moves an entity to draft or published, or archives it.
 *
 * PUT /api/admin/dossier/entities
 *   Body: { session_id: string, topic: string }
 *   Runs entity extraction immediately for the given session (useful for sessions that
 *   pre-date the editor_pass job or where extraction failed silently).
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { extractAndQueueEntities } from '@/lib/research/entity-extractor';
import { getFindingsBySession } from '@/lib/research/storage/findings';
import type { SynthesizedOutput } from '@/lib/research/types';

export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const sessionId = searchParams.get('session_id');
  if (!sessionId) return NextResponse.json({ error: 'session_id required' }, { status: 400 });

  const supabase = createServerSupabaseClient();

  // Entity links use the dossier ID, while the editor passes the research
  // session ID. Resolve the article before loading its linked profiles.
  const { data: session, error: sessionError } = await supabase
    .from('research_sessions')
    .select('topic')
    .eq('id', sessionId)
    .maybeSingle();
  const { data: dossier, error: dossierError } = session?.topic
    ? await supabase
        .from('topic_dossiers')
        .select('id')
        .eq('topic', session.topic)
        .maybeSingle()
    : { data: null, error: null };
  const dossierId = dossier?.id;

  // People: created by this session (source_session_id) OR linked via people_topics
  const [{ data: stubPeople, error: stubPeopleError }, { data: linkedPeople, error: linkedPeopleError }] = await Promise.all([
    supabase
      .from('people')
      .select('id, full_name, slug, status, credibility_tier, short_bio, extraction_notes, key_positions, research_state, research_error, research_started_at')
      .eq('source_session_id', sessionId),
    supabase
      .from('people_topics')
      .select('role, context, person:person_id(id, full_name, slug, status, credibility_tier, short_bio, research_state, research_error, research_started_at)')
      .eq('topic_id', dossierId ?? sessionId),
  ]);

  // Institutions: created by this session OR linked via institution_topics
  const [{ data: stubInstitutions, error: stubInstitutionsError }, { data: linkedInstitutions, error: linkedInstitutionsError }] = await Promise.all([
    supabase
      .from('institutions')
      .select('id, name, slug, status, institution_type, short_bio, extraction_notes, research_state, research_error, research_started_at')
      .eq('source_session_id', sessionId),
    supabase
      .from('institution_topics')
      .select('role, context, institution:institution_id(id, name, slug, status, institution_type, short_bio, research_state, research_error, research_started_at)')
      .eq('topic_id', dossierId ?? sessionId),
  ]);

  if (sessionError || dossierError || stubPeopleError || linkedPeopleError ||
      stubInstitutionsError || linkedInstitutionsError) {
    return NextResponse.json({ error: 'Profile review unavailable' }, { status: 503 });
  }

  // Merge: stub records + linked records (dedupe by id)
  const peopleMap = new Map<string, Record<string, unknown>>();

  for (const p of stubPeople ?? []) {
    peopleMap.set(p.id, {
      ...p,
      topic_role: (p.key_positions as string[])?.[0] ?? null,
      topic_context: p.short_bio,
      source: 'extracted',
    });
  }
  for (const link of linkedPeople ?? []) {
    const p = link.person as unknown as Record<string, unknown> | null;
    if (!p || !p.id) continue;
    const id = p.id as string;
    if (!peopleMap.has(id)) {
      peopleMap.set(id, { ...p, topic_role: link.role, topic_context: link.context, source: 'linked' });
    }
  }

  const institutionMap = new Map<string, Record<string, unknown>>();

  for (const i of stubInstitutions ?? []) {
    institutionMap.set(i.id, {
      ...i,
      topic_role: null,
      topic_context: i.short_bio,
      source: 'extracted',
    });
  }
  for (const link of linkedInstitutions ?? []) {
    const inst = link.institution as unknown as Record<string, unknown> | null;
    if (!inst || !inst.id) continue;
    const id = inst.id as string;
    if (!institutionMap.has(id)) {
      institutionMap.set(id, { ...inst, topic_role: link.role, topic_context: link.context, source: 'linked' });
    }
  }

  return NextResponse.json({
    people: [...peopleMap.values()],
    institutions: [...institutionMap.values()],
  });
}

export async function POST(req: NextRequest) {
  const { error: authError } = await requireAdmin();
  if (authError) return authError;
  const body = await req.json() as { expected?: string; type: 'person' | 'institution'; id: string; action: 'draft' | 'publish' | 'skip' };
  const { type, id, action } = body;

  if (!['person','institution'].includes(type) || !id || !['draft','publish','skip'].includes(action)) {
    return NextResponse.json({ error: 'type, id, and action are required' }, { status: 400 });
  }

  const supabase = createServerSupabaseClient();
  const newStatus = action === 'publish' ? 'published' : action === 'draft' ? 'draft' : 'archived';
  const table = type === 'person' ? 'people' : 'institutions';

  let change = supabase.from(table).update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', id);
  if (body.expected) change = change.eq('status', body.expected).or('research_state.is.null,research_state.neq.running');
  const { data, error } = await change.select('id').maybeSingle();
  if (!error && !data) return NextResponse.json({error:'Profile changed. Refresh before continuing.'},{status:409});
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, status: newStatus });
}

// ── PUT: trigger extraction on demand ─────────────────────────────────────────

export async function PUT(req: NextRequest) {
  const body = await req.json() as { session_id: string; topic: string };
  const { session_id, topic } = body;
  if (!session_id || !topic) {
    return NextResponse.json({ error: 'session_id and topic required' }, { status: 400 });
  }

  const supabase = createServerSupabaseClient();

  const { data: dossier, error: dossierErr } = await supabase
    .from('topic_dossiers')
    .select('id, synthesized_output')
    .eq('topic', topic)
    .single();

  if (dossierErr || !dossier?.synthesized_output) {
    return NextResponse.json({ error: 'No synthesized_output found — run assembly first' }, { status: 404 });
  }

  const output = dossier.synthesized_output as SynthesizedOutput;

  let findings: Awaited<ReturnType<typeof getFindingsBySession>> = [];
  try {
    findings = await getFindingsBySession(session_id);
  } catch {
    // non-fatal — extract without findings context
  }

  const result = await extractAndQueueEntities(session_id, topic, output, findings, dossier.id);

  return NextResponse.json({
    ok: true,
    created_people: result.created_people,
    linked_people: result.linked_people,
    created_institutions: result.created_institutions,
    linked_institutions: result.linked_institutions,
    errors: result.errors,
  });
}
