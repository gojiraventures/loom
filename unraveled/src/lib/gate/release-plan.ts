/**
 * The plan a release candidate gets (prepare-release): the live plan, plus the change's hides, edits, hidden
 * entities and audio, and the change's proof quotes (R113 3: without them a real release went to the checker
 * without the quotes its rehearsals were checked with).
 */
export interface ReleaseChange {
  slug: string;
  remove_hides?: { path: string }[];
  add_hides?: unknown[];
  add_edits?: unknown[];
  add_hide_entities?: string[];
  add_hide_audio?: boolean;
  /** The proof quotes for the new text; they replace the live plan's, which belong to the old text. */
  proof_quotes?: unknown[];
  card_edits?: unknown[];
  note?: string;
  removal_reasons?: Record<string, string>;
  /** Label of the release this change belongs to: its reruns reuse identical fresh answers. */
  release?: string;
}
export interface BasePlan { hides?: unknown[]; edits?: unknown[]; hide_entities?: string[]; hide_audio?: boolean; proof_quotes?: unknown[]; [k: string]: unknown }

export function buildReleasePlan(base: BasePlan, ch: ReleaseChange): BasePlan & { hides: unknown[]; edits: unknown[]; hide_entities: string[]; hide_audio: boolean } {
  // A take-down hide lifted because this release replaces the hidden text with a corrected, gated
  // version (Mike, 27 Dec). Refuses when the hide is not there, so it can never silently do nothing.
  let hides = (base.hides ?? []) as { kind?: string; path?: string }[];
  for (const r of ch.remove_hides ?? []) {
    if (!hides.some((h) => h.kind === 'field' && h.path === r.path)) throw new Error(`remove_hides: no field hide on ${r.path} in the live plan`);
    if (!(ch.add_edits ?? []).some((e) => (e as { path?: string }).path === r.path)) throw new Error(`remove_hides: ${r.path} is lifted but nothing replaces its text`);
    hides = hides.filter((h) => !(h.kind === 'field' && h.path === r.path));
  }
  return {
    ...base,
    hides: [...hides, ...(ch.add_hides ?? [])],
    edits: [...(base.edits ?? []), ...(ch.add_edits ?? [])],
    hide_entities: [...new Set([...(base.hide_entities ?? []), ...(ch.add_hide_entities ?? [])])],
    hide_audio: base.hide_audio === true || ch.add_hide_audio === true,
    ...(ch.proof_quotes ? { proof_quotes: ch.proof_quotes } : {}),
  };
}
