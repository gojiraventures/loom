/**
 * R130 5: the short summary at the top of the release screen. Sign-offs left come first (rare: a source that still
 * can't be read is replaced or cut before the release is made); then what changed, what was cut or hidden, what the
 * gate fixed and found, and what it noted as small, each with why.
 */
interface RunLike { fixed: unknown[]; new_failures: unknown[]; still_open: unknown[]; soft_fails: { claim: string }[]; noted?: { where: string; why: string }[] }
interface ChangeLike { after: string | null }

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

export function releaseSummary(run: RunLike, changes: ChangeLike[]): { signoffs: string[]; lines: string[]; noted: string[] } {
  const cut = changes.filter((c) => c.after === null).length;
  const noted = (run.noted ?? []).map((x) => `${x.where}: ${x.why}`);
  const lines = [
    `${n(changes.length, 'change')} readers will see; ${cut} of them cut or hidden.`,
    `The gate fixed ${n(run.fixed.length, 'problem')} and found ${run.new_failures.length ? n(run.new_failures.length, 'new one') : 'no new ones'}.${run.still_open.length ? ` ${n(run.still_open.length, 'older problem')} ${run.still_open.length === 1 ? 'is' : 'are'} still open (not part of this change).` : ''}`,
    ...(noted.length ? [`Noted as small, not blocking (${noted.length}):`] : []),
  ];
  return { signoffs: run.soft_fails.map((s) => s.claim), lines, noted };
}
