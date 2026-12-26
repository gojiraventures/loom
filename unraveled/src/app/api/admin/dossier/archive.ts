import { createHash } from 'node:crypto';
import type { createServerSupabaseClient } from '@/lib/supabase';

type Client = ReturnType<typeof createServerSupabaseClient>;
type Article = Record<string, unknown>;
const bucket = 'admin-article-history';
const digest = (text: string) => createHash('sha256').update(text).digest('hex');
const unavailable = 'Could not preserve the current article. No changes saved. Retry.';
const conflict = 'Article changed. Reload before saving again.';

export async function readArchive(db: Client, topic: string, id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw Error('Invalid snapshot');
  const { data, error } = await db.storage.from(bucket).download(digest(topic) + '/' + id + '.json');
  if (error || !data) throw Error(unavailable);
  const text = await data.text();
  if (digest(text) !== id) throw Error('Snapshot integrity check failed');
  const article = JSON.parse(text);
  if (article.topic !== topic) throw Error('Snapshot topic mismatch');
  return article;
}

// Each object is the exact row read before a write. A retry may reuse the same
// object, but only after verifying its bytes. No overwrite or delete path.
export async function checkpoint(db: Client, row: Article) {
  if (typeof row.topic !== 'string' || !row.id) throw Error(unavailable);
  const text = JSON.stringify(row);
  const id = digest(text);
  const { error } = await db.storage
    .from(bucket)
    .upload(digest(row.topic) + '/' + id + '.json', Buffer.from(text), {
      contentType: 'application/json',
      upsert: false,
    });
  if (error) await readArchive(db, row.topic, id);
  return id;
}

export async function archiveList(db: Client, topic: string) {
  const entries = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await db.storage
      .from(bucket)
      .list(digest(topic), { limit: 100, offset, sortBy: { column: 'created_at', order: 'desc' } });
    if (error || !data) throw Error(unavailable);
    for (const file of data) {
      if (!/^[a-f0-9]{64}\.json$/.test(file.name)) continue;
      entries.push({
        id: 'edit-' + file.name.slice(0, 64),
        created_at: file.created_at,
        change_summary: 'Saved article checkpoint',
      });
    }
    if (data.length < 100) return entries;
  }
}

export async function saveArticle(db: Client, row: Article, changes: Article) {
  try {
    await checkpoint(db, row);
  } catch {
    return { error: { message: unavailable, status: 503 }, data: null };
  }
  const query = db
    .from('topic_dossiers')
    .update({ ...changes, updated_at: new Date().toISOString() })
    .eq('id', row.id);
  const guarded =
    row.updated_at == null ? query.is('updated_at', null) : query.eq('updated_at', row.updated_at);
  // QA workers may update the verdict without advancing updated_at.
  const before = row.editorial_review as { status?: string } | null;
  const checked =
    before?.status == null
      ? guarded.is('editorial_review->>status', null)
      : guarded.eq('editorial_review->>status', before.status);
  const { data, error } = await checked.select('*').maybeSingle();
  // A published report is locked (migration 017): changes go through Admin → Releases.
  if (error?.code === 'UT003') return { error: { message: `${error.message} Prepare the change as a release instead (Admin → Releases).`, status: 423 }, data: null };
  if (error) return { error: { message: 'Article save failed. Reload and retry.', status: 500 }, data: null };
  if (!data) return { error: { message: conflict, status: 409 }, data: null };
  return { error: null, data };
}
