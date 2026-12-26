import { it, expect, vi } from 'vitest';
import { checkpoint, readArchive, saveArticle, archiveList } from './archive';

const original = {
  id: 'a',
  topic: 'History',
  updated_at: '2026-12-01',
  title: 'Before',
  editorial_review: { status: 'passed' },
};
function setup() {
  const files = new Map<string, Buffer>();
  const storage = {
    upload: vi.fn(async (path: string, bytes: Buffer) => {
      if (files.has(path)) return { error: new Error('Duplicate') };
      files.set(path, bytes);
      return { error: null };
    }),
    download: vi.fn(async (path: string) => ({
      data: files.has(path) ? new Blob([new Uint8Array(files.get(path)!)]) : null,
      error: null,
    })),
    list: vi.fn(async () => ({
      data: [...files.keys()].map((path) => ({ name: path.split('/')[1], created_at: '2026-12-01' })),
      error: null,
    })),
  };
  const query = {
    update: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: original }),
  };
  const db = { storage: { from: () => storage }, from: () => query } as unknown as Parameters<
    typeof checkpoint
  >[0];
  return { db, files, storage, query };
}
it('stores the pre-edit record once and verifies retries', async () => {
  const { db, files, storage } = setup();
  const id = await checkpoint(db, original);
  expect(await checkpoint(db, original)).toBe(id);
  expect(files.size).toBe(1);
  expect(storage.upload).toHaveBeenCalledWith(
    expect.any(String),
    expect.any(Buffer),
    expect.objectContaining({ upsert: false }),
  );
  expect(await readArchive(db, original.topic, id)).toEqual(original);
  expect((await archiveList(db, original.topic))[0].id).toBe('edit-' + id);
  await expect(readArchive(db, 'Other', id)).rejects.toThrow();
});
it('does not change an article if the existing checkpoint is corrupt', async () => {
  const { db, files, query } = setup();
  await checkpoint(db, original);
  for (const key of files.keys()) files.set(key, Buffer.from('{}'));
  expect((await saveArticle(db, original, { title: 'After' })).error?.status).toBe(503);
  expect(query.update).not.toHaveBeenCalled();
});
it('blocks a write if storage is unavailable', async () => {
  const { db, storage, query } = setup();
  storage.upload.mockRejectedValue(new Error('offline'));
  expect((await saveArticle(db, original, { title: 'After' })).error?.status).toBe(503);
  expect(query.update).not.toHaveBeenCalled();
});
it('checks the version and QA verdict and reports a concurrent edit', async () => {
  const { db, query } = setup();
  query.maybeSingle.mockResolvedValue({ data: null, error: null });
  const result = await saveArticle(db, original, { title: 'After' });
  expect(query.eq).toHaveBeenCalledWith('updated_at', original.updated_at);
  expect(query.eq).toHaveBeenCalledWith('editorial_review->>status', 'passed');
  expect(result.error?.status).toBe(409);
});
it('says plainly when the report is locked, instead of "retry"', async () => {
  const { db, query } = setup();
  query.maybeSingle.mockResolvedValueOnce({ data: null, error: { code: 'UT003', message: 'Published reports are locked: changing the text on "History" needs a gate run and Mike\'s approval (release), or a take-down.' } });
  const result = await saveArticle(db, original, { title: 'After' });
  expect(result.error?.status).toBe(423);
  expect(result.error?.message).toMatch(/locked.*Releases/);
});
