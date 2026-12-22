'use client';
import { useState } from 'react';
type Result = { linked: number; missing: { id: string; topic: string; platform: string }[]; probe?: string };
export function BufferCheck() {
  const [result, setResult] = useState<Result>();
  const [state, setState] = useState('idle');
  async function check() {
    setState('checking');
    setResult(undefined);
    try {
      const res = await fetch('/api/admin/social/delivery');
      if (!res.ok) throw Error();
      setResult(await res.json());
      setState('done');
    } catch {
      setState('failed');
    }
  }
  return (
    <div className="space-y-2 text-sm">
      <button className="ut-btn" disabled={state === 'checking'} onClick={check}>
        {state === 'checking' ? 'Checking…' : 'Check Buffer connection'}
      </button>
      {state === 'failed' && <p role="alert">Queue unavailable. Try again.</p>}
      {result && (
        <div role="status" className="space-y-2">
          <p>
            Overdue on Facebook and Instagram · {result.linked} with Buffer IDs · {result.missing.length}{' '}
            without IDs
          </p>
          {result.probe === 'credentials' ? (
            <p className="ut-error">
              Buffer access denied. Check the production token and account permissions before rescheduling.
            </p>
          ) : (
            result.probe && (
              <p>Oldest linked post · {result.probe}. The automatic sync checks individual receipts.</p>
            )
          )}
          {result.missing.length > 0 && (
            <p>Verify these posts against channel history before scheduling again.</p>
          )}
          {result.missing.map((r) => (
            <a
              key={r.id}
              className="block underline"
              href={
                '/admin/distribution/content?topic=' +
                encodeURIComponent(r.topic) +
                '&piece=' +
                encodeURIComponent(r.id)
              }
            >
              {r.platform} · {r.topic} ↗
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
