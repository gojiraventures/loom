/**
 * Public label for a knowledge-graph edge's epistemic status (Phase 6b).
 *
 * Only unconfirmed ties get a badge: a `documented` tie reads as established
 * fact and needs none. A `suspected` or `disputed` tie is shown — per the
 * locked decision to surface them — but always marked "reported / unconfirmed"
 * (or "disputed") and linked to the source the claim rests on, so a reader never
 * mistakes an allegation for a fact. The source is the first real evidence URL
 * on the edge; it is never fabricated (see CLAUDE.md), so if none is present we
 * say so plainly rather than invent one.
 */

type EdgeEvidence = { source_url?: string | null; quote?: string | null };

function firstSourceUrl(evidence: unknown): string | null {
  if (!Array.isArray(evidence)) return null;
  for (const e of evidence as EdgeEvidence[]) {
    if (e && typeof e.source_url === 'string' && e.source_url.trim()) return e.source_url.trim();
  }
  return null;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'source';
  }
}

export function EdgeProvenanceBadge({
  status,
  evidence,
}: {
  status?: string | null;
  evidence?: unknown;
}) {
  if (status !== 'suspected' && status !== 'disputed') return null;

  const label = status === 'disputed' ? 'Disputed · sources conflict' : 'Reported · unconfirmed';
  const tone =
    status === 'disputed'
      ? 'text-rose-400 border-rose-400/40 bg-rose-400/5'
      : 'text-amber-400 border-amber-400/40 bg-amber-400/5';
  const sourceUrl = firstSourceUrl(evidence);

  return (
    <span className="inline-flex items-center gap-1.5 flex-wrap mt-1">
      <span className={`font-mono text-[8px] uppercase tracking-widest border px-1.5 py-0.5 rounded ${tone}`}>
        {label}
      </span>
      {sourceUrl ? (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-mono text-[8px] text-text-tertiary hover:text-gold underline underline-offset-2"
        >
          {hostOf(sourceUrl)}
        </a>
      ) : (
        <span className="font-mono text-[8px] text-text-tertiary">source on file</span>
      )}
    </span>
  );
}
