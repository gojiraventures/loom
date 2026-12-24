/**
 * GET/POST /api/cron/entity-research — automatically deep-research shallow entities.
 *
 * Extraction + cross-family verification already advance confirmed people and
 * institutions to `draft` as one-line stubs. This cron expands them: it finds
 * draft entities that have NO bio sections yet (never deep-researched) and runs
 * the full research pipeline (Claude web search + Wikipedia -> structured profile
 * with bio sections, relationships, affiliations), saving the result over the stub.
 *
 * It reuses the existing /api/admin/{people,institutions}/research + save routes
 * (one implementation of each) via server-to-server calls with ADMIN_SCRIPT_SECRET.
 *
 * Bounded by ENTITY_AUTORESEARCH_PER_RUN (default 3, 0 disables) to cap per-run
 * cost; later runs pick up the next batch. CRON_SECRET-gated.
 *
 * Only `draft` (verifier-confirmed) entities are researched; `needs_review`
 * (flagged for a real discrepancy) is left for a human. Status stays `draft` after
 * research — a separate auto-publish step promotes finished profiles.
 */
import { NextRequest, NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase';
import { switchOn, PAUSED_MESSAGES } from '@/lib/ops-switches';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

const DEFAULT_PER_RUN = 2; // sequential web-search runs; 2 fits comfortably under the 300s cap
type EntityType = 'person' | 'institution';
const TABLE = { person: 'people', institution: 'institutions' } as const;
const BIO_TABLE = { person: 'people_bio_sections', institution: 'institution_bio_sections' } as const;
const FK = { person: 'person_id', institution: 'institution_id' } as const;
const NAME_COL = { person: 'full_name', institution: 'name' } as const;
const RESEARCH_STALE_MS = 6 * 60 * 1000;

function authorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`;
}

async function postJson(origin: string, path: string, body: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-admin-secret': process.env.ADMIN_SCRIPT_SECRET ?? '' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error((data.error as string) ?? `${path} returned ${res.status}`);
  return data;
}

/** Draft entities of this type that have no bio sections yet and aren't mid-run. */
async function findShallow(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  type: EntityType,
  want: number,
): Promise<Array<{ id: string; slug: string | null; name: string }>> {
  const { data: drafts } = await supabase
    .from(TABLE[type])
    .select(`id, slug, research_state, research_started_at, ${NAME_COL[type]}`)
    .eq('status', 'draft')
    .order('created_at', { ascending: true })
    .limit(want * 6);
  if (!drafts?.length) return [];

  const out: Array<{ id: string; slug: string | null; name: string }> = [];
  for (const row of drafts as unknown as Array<Record<string, unknown>>) {
    if (out.length >= want) break;
    const state = row.research_state as string | null;
    const startedAt = row.research_started_at ? new Date(row.research_started_at as string).getTime() : 0;
    if (state === 'running' && Date.now() - startedAt < RESEARCH_STALE_MS) continue; // in-flight
    const { count } = await supabase
      .from(BIO_TABLE[type])
      .select('id', { count: 'exact', head: true })
      .eq(FK[type], row.id as string);
    if ((count ?? 0) > 0) continue; // already deep
    out.push({ id: row.id as string, slug: (row.slug as string | null) ?? null, name: row[NAME_COL[type]] as string });
  }
  return out;
}

async function researchOne(
  supabase: ReturnType<typeof createServerSupabaseClient>,
  origin: string,
  type: EntityType,
  entity: { id: string; slug: string | null; name: string },
): Promise<{ name: string; ok: boolean; error?: string }> {
  const table = TABLE[type];
  await supabase.from(table)
    .update({ research_state: 'running', research_error: null, research_started_at: new Date().toISOString() })
    .eq('id', entity.id);
  try {
    const data = await postJson(origin, `/api/admin/${table}/research`, { name: entity.name, description: '' });
    const researched = (type === 'person' ? data.person : data.institution) as Record<string, unknown>;
    if (!researched) throw new Error('research returned no entity');
    // Keep the stub's slug so the save upserts over it (preserving its topic links).
    const record = { ...researched, slug: entity.slug ?? researched.slug, status: 'draft' };
    await postJson(origin, `/api/admin/${table}`, {
      [type]: record,
      bio_sections: researched.bio_sections ?? [],
      suggested_relationships: researched.suggested_relationships ?? [],
      ...(type === 'person' ? { suggested_books: researched.suggested_books ?? [] } : {}),
    });
    await supabase.from(table).update({ research_state: 'done', research_error: null }).eq('slug', record.slug as string);
    return { name: entity.name, ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await supabase.from(table).update({ research_state: 'failed', research_error: message.slice(0, 500) }).eq('id', entity.id);
    return { name: entity.name, ok: false, error: message };
  }
}

async function handle(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (await switchOn('research_queue_paused')) return NextResponse.json({ ok: true, skipped: PAUSED_MESSAGES.research_queue_paused }, { status: 423 });
  if (!process.env.ADMIN_SCRIPT_SECRET) {
    return NextResponse.json({ error: 'ADMIN_SCRIPT_SECRET not set (needed for server-to-server research calls)' }, { status: 500 });
  }

  const sp = new URL(req.url).searchParams;
  const perRun = Math.max(0, Math.min(Number(sp.get('limit')) || Number(process.env.ENTITY_AUTORESEARCH_PER_RUN ?? DEFAULT_PER_RUN), 10));
  if (perRun === 0) return NextResponse.json({ ok: true, disabled: true, researched: 0 });

  const supabase = createServerSupabaseClient();
  // Split the budget across people and institutions, favouring whichever has work.
  const people = await findShallow(supabase, 'person', perRun);
  const institutions = await findShallow(supabase, 'institution', perRun);

  // Interleave, then cap at perRun total so one run never exceeds the budget.
  const queue: Array<{ type: EntityType; e: { id: string; slug: string | null; name: string } }> = [];
  for (let i = 0; i < Math.max(people.length, institutions.length); i++) {
    if (people[i]) queue.push({ type: 'person', e: people[i] });
    if (institutions[i]) queue.push({ type: 'institution', e: institutions[i] });
  }
  const batch = queue.slice(0, perRun);

  const results = [];
  for (const item of batch) results.push({ type: item.type, ...(await researchOne(supabase, req.nextUrl.origin, item.type, item.e)) });

  // How many shallow drafts remain (so the schedule's progress is visible).
  const [{ count: pplLeft }, { count: instLeft }] = await Promise.all([
    supabase.from('people').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
    supabase.from('institutions').select('id', { count: 'exact', head: true }).eq('status', 'draft'),
  ]);

  return NextResponse.json({
    ok: true,
    researched: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
    draft_entities_remaining: { people: pplLeft ?? 0, institutions: instLeft ?? 0 },
  });
}

export const GET = handle;
export const POST = handle;
