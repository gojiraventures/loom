/**
 * Independently verify the knowledge-graph edges already proposed by the
 * pipeline, and re-dispose them: confirmed edges auto-approve, reversed ones
 * get flipped then approved, unsupported ones are rejected. A cross-family
 * verifier (Gemini) checks each edge against its own evidence — the same gate
 * the live pipeline now uses — so bulk auto-approval is trustworthy.
 *
 *   npx tsx --env-file=.env.local scripts/verify-graph-edges.mts           (dry run: counts only)
 *   npx tsx --env-file=.env.local scripts/verify-graph-edges.mts --apply   (verify + write)
 *
 * --apply makes Gemini calls and updates the production database. A suspected/
 * disputed tie naming a living person stays queued even when confirmed
 * (defamation hard stop). Rejected edges are marked review_state='rejected'
 * (kept for audit, hidden from the public graph).
 */
import { createServerSupabaseClient } from '../src/lib/supabase';
import { verifyEdges, type VerifyCandidate } from '../src/lib/graph/edge-verifier';
import { decideEdgeDisposition, resolveEpistemicStatus, type EpistemicStatus } from '../src/lib/graph/edge-provenance';

const APPLY = process.argv.includes('--apply');
const sb = createServerSupabaseClient();
const log = (m: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

type Side = { idCol: string; id: string; type: 'person' | 'institution'; name: string; died: string | null };
interface Edge {
  table: string; id: string; relType: string; relCol: string;
  subj: Side; obj: Side; status: EpistemicStatus; quotes: string[]; sourceCount: number; proposed_by: string | null;
}

function quotesOf(evidence: unknown): string[] {
  if (!Array.isArray(evidence)) return [];
  const seen = new Set<string>(); const out: string[] = [];
  for (const e of evidence) {
    const q = typeof (e as { quote?: unknown })?.quote === 'string' ? (e as { quote: string }).quote : '';
    if (q && !seen.has(q)) { seen.add(q); out.push(q); }
    if (out.length >= 6) break;
  }
  return out;
}

async function load(): Promise<Edge[]> {
  const [people, insts] = await Promise.all([
    sb.from('people').select('id, full_name, died_date'),
    sb.from('institutions').select('id, name'),
  ]);
  const P = new Map((people.data ?? []).map((p) => [p.id as string, p]));
  const I = new Map((insts.data ?? []).map((i) => [i.id as string, i]));
  const prov = 'id, epistemic_status, evidence, evidence_urls, proposed_by';
  const [pp, ii, pi] = await Promise.all([
    sb.from('people_relationships').select(`${prov}, relationship_type, person_a_id, person_b_id`).not('proposed_by', 'is', null),
    sb.from('institution_relationships').select(`${prov}, relationship_type, institution_a_id, institution_b_id`).not('proposed_by', 'is', null),
    sb.from('people_institutions').select(`${prov}, relationship, person_id, institution_id`).not('proposed_by', 'is', null),
  ]);
  const edges: Edge[] = [];
  const common = (r: Record<string, unknown>) => ({
    status: (r.epistemic_status as EpistemicStatus) ?? 'suspected',
    quotes: quotesOf(r.evidence),
    sourceCount: Array.isArray(r.evidence_urls) ? r.evidence_urls.length : 0,
    proposed_by: (r.proposed_by as string) ?? null,
  });
  for (const r of (pp.data ?? []) as Record<string, unknown>[]) {
    const a = P.get(r.person_a_id as string), b = P.get(r.person_b_id as string);
    if (!a || !b) continue;
    edges.push({ table: 'people_relationships', id: r.id as string, relType: r.relationship_type as string, relCol: 'relationship_type',
      subj: { idCol: 'person_a_id', id: a.id as string, type: 'person', name: a.full_name as string, died: (a.died_date as string) ?? null },
      obj: { idCol: 'person_b_id', id: b.id as string, type: 'person', name: b.full_name as string, died: (b.died_date as string) ?? null }, ...common(r) });
  }
  for (const r of (ii.data ?? []) as Record<string, unknown>[]) {
    const a = I.get(r.institution_a_id as string), b = I.get(r.institution_b_id as string);
    if (!a || !b) continue;
    edges.push({ table: 'institution_relationships', id: r.id as string, relType: r.relationship_type as string, relCol: 'relationship_type',
      subj: { idCol: 'institution_a_id', id: a.id as string, type: 'institution', name: a.name as string, died: null },
      obj: { idCol: 'institution_b_id', id: b.id as string, type: 'institution', name: b.name as string, died: null }, ...common(r) });
  }
  for (const r of (pi.data ?? []) as Record<string, unknown>[]) {
    const a = P.get(r.person_id as string), b = I.get(r.institution_id as string);
    if (!a || !b) continue;
    edges.push({ table: 'people_institutions', id: r.id as string, relType: r.relationship as string, relCol: 'relationship',
      subj: { idCol: 'person_id', id: a.id as string, type: 'person', name: a.full_name as string, died: (a.died_date as string) ?? null },
      obj: { idCol: 'institution_id', id: b.id as string, type: 'institution', name: b.name as string, died: null }, ...common(r) });
  }
  return edges;
}

async function main() {
  console.log(APPLY ? '=== APPLY: verifying + writing ===' : '=== DRY RUN: counts only (no Gemini, no writes) ===');
  const edges = await load();
  log(`${edges.length} pipeline edges found`);
  if (!APPLY) { log('Re-run with --apply to verify and re-dispose.'); return; }

  // Topic per session for verifier context.
  const sessionIds = [...new Set(edges.map((e) => e.proposed_by).filter(Boolean))] as string[];
  const topics = new Map<string, string>();
  for (let i = 0; i < sessionIds.length; i += 50) {
    const { data } = await sb.from('research_sessions').select('id, topic').in('id', sessionIds.slice(i, i + 50));
    for (const s of data ?? []) topics.set(s.id as string, s.topic as string);
  }

  const totals = { confirm: 0, flip: 0, reject: 0, approved: 0, queued: 0, errors: 0 };
  const now = new Date().toISOString();

  // Verify in chunks (grouped loosely by session topic for context).
  const CHUNK = 25;
  for (let i = 0; i < edges.length; i += CHUNK) {
    const batch = edges.slice(i, i + CHUNK);
    const topic = topics.get(batch[0].proposed_by ?? '') ?? 'various topics';
    const candidates: VerifyCandidate[] = batch.map((e) => ({
      subject: e.subj.name, subject_type: e.subj.type, relationship_type: e.relType,
      object: e.obj.name, object_type: e.obj.type, epistemic_status: e.status, evidence_quotes: e.quotes,
    }));
    let verdicts;
    try { verdicts = await verifyEdges(topic, candidates); }
    catch (err) { log(`  ! verify batch failed: ${err instanceof Error ? err.message : String(err)}`); totals.errors += batch.length; continue; }

    for (let j = 0; j < batch.length; j++) {
      const e = batch[j]; const v = verdicts[j] ?? { verdict: 'reject' as const, status: null };
      try {
        if (v.verdict === 'reject') {
          totals.reject++;
          await sb.from(e.table).update({ review_state: 'rejected', auto_approved: false, reviewed_by: 'gemini-verify', reviewed_at: now }).eq('id', e.id);
          continue;
        }
        const sameType = e.subj.type === e.obj.type;
        const flip = v.verdict === 'flip' && sameType;
        if (v.verdict === 'flip' && !sameType) { // can't flip fixed orientation → treat as reject
          totals.reject++;
          await sb.from(e.table).update({ review_state: 'rejected', auto_approved: false, reviewed_by: 'gemini-verify', reviewed_at: now }).eq('id', e.id);
          continue;
        }
        v.verdict === 'flip' ? totals.flip++ : totals.confirm++;

        const subj = flip ? e.obj : e.subj;
        const obj = flip ? e.subj : e.obj;
        const status = resolveEpistemicStatus((v.status as EpistemicStatus) ?? e.status, e.sourceCount);
        const involvesLiving = (subj.type === 'person' && !subj.died) || (obj.type === 'person' && !obj.died);
        const disposition = decideEdgeDisposition({ epistemic_status: status, involvesLivingPrivateIndividual: involvesLiving, verified: true });

        const update: Record<string, unknown> = {
          epistemic_status: status,
          review_state: disposition.review_state,
          auto_approved: disposition.auto_approved,
          reviewed_by: disposition.auto_approved ? 'gemini-verify' : null,
          reviewed_at: disposition.auto_approved ? now : null,
        };
        if (flip) { update[e.subj.idCol] = e.obj.id; update[e.obj.idCol] = e.subj.id; }
        const { error } = await sb.from(e.table).update(update).eq('id', e.id);
        if (error) { totals.errors++; log(`  ! ${e.subj.name}->${e.obj.name}: ${error.message}`); continue; }
        disposition.auto_approved ? totals.approved++ : totals.queued++;
      } catch (err) {
        totals.errors++; log(`  ! ${e.subj.name}->${e.obj.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    log(`verified ${Math.min(i + CHUNK, edges.length)}/${edges.length}`);
  }

  console.log('\n=== Summary ===');
  console.log(`Verdicts:   ${totals.confirm} confirm, ${totals.flip} flip, ${totals.reject} reject`);
  console.log(`Disposed:   ${totals.approved} auto-approved, ${totals.queued} queued (hard stop), ${totals.reject} rejected`);
  console.log(`Errors:     ${totals.errors}`);
}

main().then(() => process.exit(0)).catch((err) => { console.error(err); process.exit(1); });
