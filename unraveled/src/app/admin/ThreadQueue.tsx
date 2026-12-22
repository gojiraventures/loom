'use client';

import { useEffect, useState } from 'react';

export function useThreadQueue<T>(resource: 'leads' | 'suggestions', status: string) {
  const size = resource === 'leads' ? 20 : 50;
  const [page, setPage] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ rows: T[]; total: number; key: string }>();
  const [failed, setFailed] = useState('');
  const [notice, setNotice] = useState('');
  const offset = page * size;
  const url = `/api/admin/thread/${resource}?status=${status}&limit=${size}&offset=${offset}`;
  const key = url + ':' + attempt;
  const current = result?.key === key ? result : undefined;
  const reload = () => setAttempt(n => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw Error();
        const data = await response.json();
        if (!Array.isArray(data[resource]) || !Number.isSafeInteger(data.total)) throw Error();
        if (controller.signal.aborted) return;
        if (offset && offset >= data.total) {
          setPage(Math.max(0, Math.ceil(data.total / size) - 1));
          return;
        }
        setResult({ rows: data[resource], total: data.total, key });
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(key); });
    return () => controller.abort();
  }, [url, key, offset, size, resource]);

  const controls = (
    <>
      {notice && <p role="alert" className="ut-error">{notice}</p>}
      {failed === key ? (
        <div role="alert" className="ut-tools">
          Could not load {resource}. <button onClick={reload}>Retry</button>
        </div>
      ) : current && (
        <div className="ut-tools">
          <span role="status" className="ut-small mr-auto">
            {current.total ? `${offset + 1}–${offset + current.rows.length} of ` : ''}
            {current.total} {resource} · {status.replaceAll('_', ' ')} · {size} per page
          </span>
          <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          <button disabled={offset + size >= current.total} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}
    </>
  );
  return { rows: current?.rows ?? [], loading: !current && failed !== key, failed: failed === key,
    controls, reload, setNotice, reset: () => { setPage(0); setNotice(''); reload(); } };
}
