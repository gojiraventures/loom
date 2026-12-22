'use client';
import { useState, useEffect } from 'react';
type Payload = {
  scheduled: string[];
  manual: string[];
  images: string[];
  alts: string[];
  revision: string;
  live: boolean;
};
export function PostPreview({
  id,
  revision,
  platform,
  onReady,
}: {
  id: string;
  revision: string;
  platform: string;
  onReady: (revision: string) => void;
}) {
  const [payload, setPayload] = useState<Payload>();
  const [manual, setManual] = useState(false);
  const [failure, setFailure] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    onReady('');
    fetch('/api/admin/social/preview?id=' + encodeURIComponent(id), { signal: c.signal })
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw Error(data.error || 'Preview unavailable');
        if (data.revision !== revision) throw Error('Revision changed. Reload the post.');
        if (c.signal.aborted) return;
        setPayload(data);
        if (data.live) onReady(revision);
      })
      .catch((e) => {
        if (!c.signal.aborted) setFailure(e.message);
      });
    return () => c.abort();
  }, [attempt, id, onReady, revision]);
  if (failure)
    return (
      <button
        className="ut-error"
        onClick={() => {
          setFailure('');
          setAttempt((a) => a + 1);
        }}
      >
        {failure} · Retry
      </button>
    );
  if (!payload) return <p>Preparing preview…</p>;
  const media = (
    <div className="flex overflow-x-auto snap-x">
      {payload.images.map((url, i) => (
        <figure key={url + i} className="w-full shrink-0 snap-start">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={payload.alts[i] || 'Selected post image'}
            className="w-full rounded-lg"
            onError={() => {
              setFailure('Image unavailable');
              onReady('');
            }}
          />
          <figcaption className="ut-small">
            {i + 1} / {payload.images.length}{' '}
            {payload.alts[i] && (
              <details>
                <summary>Alt text</summary>
                {payload.alts[i]}
              </details>
            )}
          </figcaption>
        </figure>
      ))}
    </div>
  );
  return (
    <section className="rounded-xl border border-border bg-white p-3 text-sm space-y-3">
      {!payload.live && <p className="ut-error">Source article is offline.</p>}
      {platform === 'x' && (
        <div className="ut-tools">
          <button
            aria-pressed={!manual}
            onClick={() => {
              setManual(false);
              onReady(payload.live ? revision : '');
            }}
          >
            Preview schedule
          </button>
          <button
            aria-pressed={manual}
            onClick={() => {
              setManual(true);
              onReady(payload.live ? 'manual-' + revision : '');
            }}
          >
            Preview Post Now
          </button>
        </div>
      )}
      {(manual ? payload.manual : payload.scheduled).map((text, i) => (
        <article className="space-y-2 border-t border-border pt-2" key={i}>
          <header className="flex gap-2 items-center">
            <b className="rounded-full bg-[#143433] text-white p-2">U</b>
            <strong>Unraveled Truth</strong>
            <small>{platform.toUpperCase()}</small>
          </header>
          {platform === 'instagram' && media}
          <p className="whitespace-pre-wrap break-words">{text}</p>
          {!i && platform !== 'instagram' && media}
        </article>
      ))}
    </section>
  );
}
