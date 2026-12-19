import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import {
  EDGE_TABLES,
  type EdgeTable,
  type ReviewEdge,
  type ReviewEvidence,
} from '@/lib/graph/review-types';

const headers = { 'Cache-Control': 'private, no-store' };

function normalizeEvidence(raw: unknown): ReviewEvidence[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ReviewEvidence[] = [];
  for (const e of raw) {
    const quote = typeof e?.quote === 'string' ? e.quote : '';
    if (!quote || seen.has(quote)) continue;
    seen.add(quote);
    out.push({ quote, source_url: typeof e?.source_url === 'string' ? e.source_url : null });
    if (out.length >= 6) break;
  }
  return out;
}

// ── GET: all pipeline-proposed edges, normalized across the three tables ──────
export async function GET() {
  const { error: authErr } = await requireAdmin();
  if (authErr) return authErr;

  const db = createServerSupabaseClient();
  const [people, insts] = await Promise.all([
    db.from('people').select('id, full_name'),
    db.from('institutions').select('id, name'),
  ]);
  const pName = new Map((people.data ?? []).map((p) => [p.id as string, p.full_name as string]));
  const iName = new Map((insts.data ?? []).map((i) => [i.id as string, i.name as string]));

  const prov = 'id, epistemic_status, confidence, review_state, auto_approved, evidence, proposed_by';
  const [pp, ii, pi] = await Promise.all([
    db.from('people_relationships').select(`${prov}, relationship_type, person_a_id, person_b_id`).not('proposed_by', 'is', null),
    db.from('institution_relationships').select(`${prov}, relationship_type, institution_a_id, institution_b_id`).not('proposed_by', 'is', null),
    db.from('people_institutions').select(`${prov}, relationship, person_id, institution_id`).not('proposed_by', 'is', null),
  ]);

  const edges: ReviewEdge[] = [];
  const base = (r: Record<string, unknown>) => ({
    epistemic_status: r.epistemic_status as ReviewEdge['epistemic_status'],
    confidence: (r.confidence as number | null) ?? null,
    review_state: r.review_state as ReviewEdge['review_state'],
    auto_approved: Boolean(r.auto_approved),
    evidence: normalizeEvidence(r.evidence),
  });
  for (const r of (pp.data ?? []) as Record<string, unknown>[]) {
    edges.push({
      table: 'people_relationships', id: r.id as string,
      subject: pName.get(r.person_a_id as string) ?? '(unknown)', subject_type: 'person',
      object: pName.get(r.person_b_id as string) ?? '(unknown)', object_type: 'person',
      relationship_type: r.relationship_type as string, can_flip: true, ...base(r),
    });
  }
  for (const r of (ii.data ?? []) as Record<string, unknown>[]) {
    edges.push({
      table: 'institution_relationships', id: r.id as string,
      subject: iName.get(r.institution_a_id as string) ?? '(unknown)', subject_type: 'institution',
      object: iName.get(r.institution_b_id as string) ?? '(unknown)', object_type: 'institution',
      relationship_type: r.relationship_type as string, can_flip: true, ...base(r),
    });
  }
  for (const r of (pi.data ?? []) as Record<string, unknown>[]) {
    edges.push({
      table: 'people_institutions', id: r.id as string,
      subject: pName.get(r.person_id as string) ?? '(unknown)', subject_type: 'person',
      object: iName.get(r.institution_id as string) ?? '(unknown)', object_type: 'institution',
      relationship_type: r.relationship as string, can_flip: false, ...base(r),
    });
  }

  // Proposed first, then recently auto-approved; within each, lowest confidence first
  // (the ones most needing a human eye).
  edges.sort((a, b) => {
    if (a.review_state !== b.review_state) return a.review_state === 'proposed' ? -1 : 1;
    return (a.confidence ?? 0) - (b.confidence ?? 0);
  });

  return NextResponse.json({ edges }, { headers });
}

// ── POST: { table, id, action } — approve | reject | flip ─────────────────────
export async function POST(req: Request) {
  const { user, error: authErr } = await requireAdmin();
  if (authErr) return authErr;

  const body = await req.json().catch(() => ({})) as { table?: string; id?: string; action?: string };
  const { table, id, action } = body;
  if (!table || !EDGE_TABLES.includes(table as EdgeTable) || !id) {
    return NextResponse.json({ error: 'table and id are required' }, { status: 400, headers });
  }

  const db = createServerSupabaseClient();
  const now = new Date().toISOString();
  const reviewer = user?.email ?? 'admin';

  if (action === 'approve' || action === 'reject') {
    const { error } = await db.from(table).update({
      review_state: action === 'approve' ? 'approved' : 'rejected',
      auto_approved: false,
      reviewed_by: reviewer,
      reviewed_at: now,
    }).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500, headers });
    return NextResponse.json({ ok: true }, { headers });
  }

  if (action === 'flip') {
    // Swap endpoints for person↔person / institution↔institution; leaves it
    // still 'proposed' so the operator confirms the now-corrected direction.
    const cols: Record<string, [string, string]> = {
      people_relationships: ['person_a_id', 'person_b_id'],
      institution_relationships: ['institution_a_id', 'institution_b_id'],
    };
    const pair = cols[table];
    if (!pair) return NextResponse.json({ error: 'This edge type cannot be flipped' }, { status: 400, headers });
    const { data: row, error: readErr } = await db.from(table).select(`${pair[0]}, ${pair[1]}`).eq('id', id).single();
    if (readErr || !row) return NextResponse.json({ error: readErr?.message ?? 'Not found' }, { status: 404, headers });
    const r = row as unknown as Record<string, string>;
    const { error } = await db.from(table).update({ [pair[0]]: r[pair[1]], [pair[1]]: r[pair[0]] }).eq('id', id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500, headers });
    return NextResponse.json({ ok: true }, { headers });
  }

  return NextResponse.json({ error: 'unknown action' }, { status: 400, headers });
}
