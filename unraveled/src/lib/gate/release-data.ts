/**
 * Server-side reads for the approval screen (service key, read only). Nothing here can approve,
 * sign off or take down: those go from Mike's own logged-in browser straight to the database, which
 * checks his account and two-step login itself.
 */
import { createServerSupabaseClient } from '@/lib/supabase';
import type { Card, SoftFail, Verdict, Version } from './release';
import type { GateIssue } from './types';

export interface GateRunRow {
  id: string; candidate_id: string; fingerprint: string; verdict: Verdict; fixed: GateIssue[]; new_failures: GateIssue[]; still_open: GateIssue[];
  soft_fails: SoftFail[]; checker: string; ran_at: string;
  /** R130: small faults and read-in-full sources that don't block (migration 023; absent before it). */
  noted?: { check: string; where: string; reason: string; why: string }[];
}
export interface CandidateRow {
  id: string; dossier_id: string; is_new_report: boolean; plan: unknown; card_edits: unknown[]; report: Version['report']; cards: Card[];
  fingerprint: string; batch: string | null; note: string | null; created_by: string; created_at: string;
}
export interface PendingRelease {
  candidate: CandidateRow; run: GateRunRow | null; title: string; slug: string | null; published: boolean; current: boolean;
  signoffs: { claim_key: string; decision: 'accept' | 'cut' | 'send_back'; decided_by: string; decided_at: string }[];
}

const db = () => createServerSupabaseClient();

async function enrich(c: CandidateRow): Promise<PendingRelease> {
  const sb = db();
  const [{ data: runs }, { data: d }, { data: current }] = await Promise.all([
    sb.from('gate_runs').select('*').eq('candidate_id', c.id).eq('fingerprint', c.fingerprint).order('ran_at', { ascending: false }).limit(1),
    sb.from('topic_dossiers').select('title, slug, published').eq('id', c.dossier_id).single(),
    sb.rpc('candidate_is_current', { cand: c.id }),
  ]);
  const run = (runs?.[0] ?? null) as GateRunRow | null;
  const { data: signoffs } = run ? await sb.from('release_signoffs').select('claim_key, decision, decided_by, decided_at').eq('gate_run_id', run.id) : { data: [] };
  return { candidate: c, run, title: d?.title ?? c.report.title, slug: d?.slug ?? null, published: !!d?.published, current: current === true, signoffs: (signoffs ?? []) as PendingRelease['signoffs'] };
}

/** Every candidate not yet released: the newest one per report, with its gate run on that exact version. */
export async function listPending(): Promise<PendingRelease[]> {
  const sb = db();
  const [{ data: cands }, { data: approved }] = await Promise.all([
    sb.from('release_candidates').select('*').order('created_at', { ascending: false }).limit(500),
    sb.from('release_approvals').select('candidate_id'),
  ]);
  const done = new Set((approved ?? []).map((a) => a.candidate_id as string));
  const newest = new Map<string, CandidateRow>();
  for (const c of (cands ?? []) as CandidateRow[]) if (!newest.has(c.dossier_id)) newest.set(c.dossier_id, c);
  const open = [...newest.values()].filter((c) => !done.has(c.id));
  return Promise.all(open.map(enrich));
}

export async function loadRelease(id: string) {
  const sb = db();
  const { data: c } = await sb.from('release_candidates').select('*').eq('id', id).maybeSingle();
  if (!c) return null;
  const pending = await enrich(c as CandidateRow);
  const [{ data: live }, { data: approved }, { data: removed }, { data: lastRelease }] = await Promise.all([
    sb.rpc('live_version', { dossier: c.dossier_id }),
    sb.from('release_approvals').select('approved_by, approved_at').eq('candidate_id', id).maybeSingle(),
    sb.from('removed_claims').select('claim, removed_at').or(`dossier_id.eq.${c.dossier_id},dossier_id.is.null`),
    sb.from('release_log').select('id, at, details').eq('dossier_id', c.dossier_id).eq('action', 'release').order('id', { ascending: false }).limit(1),
  ]);
  return {
    ...pending,
    live: (live as (Version & { published: boolean; fingerprint: string }) | null) ?? null,
    approved: approved as { approved_by: string; approved_at: string } | null,
    removed: (removed ?? []) as { claim: string; removed_at: string }[],
    lastRelease: (lastRelease?.[0] ?? null) as { id: number; at: string; details: { prior?: { plan?: unknown; cards?: Card[] } } } | null,
  };
}

/** For the report page's admin preview: the candidate's plan and cards. */
export async function candidatePreview(id: string): Promise<{ dossier_id: string; topic: string; plan: unknown; cards: Card[]; fingerprint: string } | null> {
  const sb = db();
  const { data: c } = await sb.from('release_candidates').select('dossier_id, plan, cards, fingerprint').eq('id', id).maybeSingle();
  if (!c) return null;
  const { data: d } = await sb.from('topic_dossiers').select('topic').eq('id', c.dossier_id).single();
  return d ? { dossier_id: c.dossier_id, topic: d.topic, plan: c.plan, cards: c.cards as Card[], fingerprint: c.fingerprint } : null;
}
