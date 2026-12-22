import { createHash } from 'node:crypto';
import { requireAdmin } from '@/lib/auth';
import { createServerSupabaseClient } from '@/lib/supabase';
import { choices, duplicatePairs, type Profile, type Pair } from '@/app/admin/library/relationships/model';
const bucket = 'admin-knowledge-reviews';
const headers = { 'Cache-Control': 'private, no-store' };
const fail = (error: string, status = 503) => Response.json({ error }, { status });
function file(key: string, version: number) {
  return 'records/' + key + '-' + String(version).padStart(8, '0') + '.json';
}
async function read() {
  const db = createServerSupabaseClient();
  async function rows(table: string, select: string) {
    const result: Record<string, string>[] = [];
    for (let start = 0; ; start += 500) {
      const { data, error } = await db
        .from(table)
        .select(select)
        .order('id')
        .range(start, start + 499);
      if (error || !data) throw Error();
      result.push(...(data as unknown as Record<string, string>[]));
      if (data.length < 500) return result;
    }
  }
  const edges = 'id,source_id,target_id,relationship_type,start_year,end_year,description';
  const [people, orgs, pp, ii, pi] = await Promise.all([
    rows('people', 'id,full_name,status,short_bio,slug'),
    rows('institutions', 'id,name,status,short_bio,slug'),
    rows('people_connections', edges),
    rows('institution_connections', edges),
    rows('people_institutions', 'id,person_id,institution_id,relationship,start_year,end_year,description'),
  ]);
  const profiles: Profile[] = [
    ...people.map((p) => ({ ...p, name: p.full_name, kind: 'person' })),
    ...orgs.map((i) => ({ ...i, kind: 'institution' })),
  ] as Profile[];
  const index = new Map(profiles.map((p) => [p.kind + p.id, p]));
  const versions = new Map<string, { n: number; decision: string }>();
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db.storage
      .from(bucket)
      .list('records', { offset, limit: 100, sortBy: { column: 'name', order: 'asc' } });
    if (error || !data) throw Error();
    for (const item of data) {
      const match = item.name.match(/^([a-f0-9]{64})-(\d{8})\.json$/);
      if (!match) continue;
      const n = Number(match[2]);
      if (n > (versions.get(match[1])?.n ?? 0)) versions.set(match[1], { n, decision: 'Reviewed' });
    }
    if (data.length < 100) break;
  }
  const pairs: Pair[] = [];
  let missing = 0;
  function add(
    kind: Pair['kind'],
    left: Profile | undefined,
    right: Profile | undefined,
    relation: string,
    detail: string,
    id: string,
  ) {
    if (!left || !right) {
      missing++;
      return;
    }
    const key = createHash('sha256')
      .update(JSON.stringify([kind, id, left, right, relation, detail]))
      .digest('hex');
    const prior = versions.get(key);
    pairs.push({
      kind,
      left,
      right,
      relation,
      detail,
      key,
      version: prior?.n ?? 0,
      decision: prior?.decision,
    });
  }
  for (const r of [...pp, ...ii, ...pi]) {
    const kind = r.person_id ? 'person' : pp.includes(r) ? 'person' : 'institution';
    add(
      'relationship',
      index.get(kind + (r.source_id || r.person_id)),
      index.get((r.institution_id ? 'institution' : kind) + (r.target_id || r.institution_id)),
      r.relationship_type || r.relationship || 'Unspecified',
      [r.start_year || r.end_year ? [r.start_year || '?', r.end_year || '?'].join('–') : '', r.description]
        .filter(Boolean)
        .join(' · '),
      r.id,
    );
  }
  for (const { left, right, reason } of duplicatePairs(profiles))
    add(
      'identity',
      left,
      right,
      reason,
      'Compare biographies and sourced identities before recommending a merge.',
      'identity',
    );
  return { pairs, missing, profiles: profiles.length };
}
export async function GET(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const params = new URL(req.url).searchParams;
  const key = params.get('key');
  try {
    if (!key) return Response.json(await read(), { headers });
    const version = Number(params.get('version'));
    if (!/^[a-f0-9]{64}$/.test(key) || !Number.isSafeInteger(version) || version < 1 || version > 99999999)
      return fail('Invalid review', 400);
    const { data } = await createServerSupabaseClient().storage.from(bucket).download(file(key, version));
    if (!data) return fail('Review unavailable');
    const { decision, note, source, at } = JSON.parse(await data.text());
    return Response.json({ decision, note, source, at }, { headers });
  } catch {
    return fail('Knowledge records unavailable');
  }
}
export async function POST(req: Request) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  try {
    const { key, version, decision, note, source } = await req.json();
    if (
      typeof note !== 'string' ||
      !note.trim() ||
      note.length > 3000 ||
      typeof source !== 'string' ||
      !source.trim() ||
      source.length > 1000
    )
      return fail('Enter evidence and a reference.', 400);
    const pair = (await read()).pairs.find((p) => p.key === key);
    if (!pair || pair.version !== version || !choices[pair.kind].includes(decision))
      return fail('Record changed. Reload to review.', 409);
    const record = { pair, decision, note, source, at: new Date().toISOString(), actor: user?.id };
    const { error: failure } = await createServerSupabaseClient()
      .storage.from(bucket)
      .upload(file(key, version + 1), JSON.stringify(record), {
        contentType: 'application/json',
        upsert: false,
      });
    if (failure) return fail('Review not confirmed. Refresh and verify.', 409);
    return Response.json({ ok: true });
  } catch {
    return fail('Review unavailable');
  }
}
