import SAFETY_LIST from './safety-list.json';
/**
 * Health-sensitivity flag (Phase 4). Reports that make medical / health claims
 * (treatments, drugs, therapies, clinical effects) carry higher stakes: an
 * observational finding must not read as proof of cause, and the page must say
 * plainly that it is not medical advice and has not had qualified medical review.
 * This is a keyword detector — deliberately conservative (false positives just add
 * a harmless caveat; false negatives are the risk we avoid).
 */

// Health-ADVICE signals (things a reader might act on), kept specific so generic
// words like "disease"/"treatment"/"cure" in a historical report don't false-flag.
const HEALTH_RE = /\b(therap(y|ies|eutic)|clinical (trial|stud)|dosage|dose[sd]?|microdos|pharmacolog|psychedelic|psilocybin|ayahuasca|LSD|DMT|heliotherap|phototherap|vitamin|dietary supplement|placebo|contraindicat|standard of care|medical treatment|prescription (drug|medication)|over.the.counter)\b/i;

export function isHealthSensitive(...texts: (string | null | undefined)[]): boolean {
  const blob = texts.filter(Boolean).join(' ');
  return HEALTH_RE.test(blob);
}

/** R29 A4: whether a report page shows the health note. The stored flag was set only when a report was first
 *  assembled, from its title, subtitle and summary, and never on reports built before 23 Dec, so it went missing
 *  silently on most of them. The page now also reads the report's own prose; source titles are left out, so a
 *  journal called "Alternative Therapies…" in a bibliography does not flag a report on temple acoustics. */
const SOURCE_KEYS = new Set(['sources', 'additional_sources']);
export function showsHealthNote(output: Record<string, unknown> | null | undefined): boolean {
  if (!output) return false;
  if (output.health_sensitive) return true;
  const prose = JSON.stringify(output, (k, v) => (SOURCE_KEYS.has(k) ? undefined : v));
  // R30: one passing health word ("radiation therapy equipment" in a biography) is not a health page. A substance on
  // the reviewed safety list, or two health words, is.
  if (DANGER_NAMES.some((re) => re.test(prose))) return true;
  return (prose.match(new RegExp(HEALTH_RE.source, 'gi')) ?? []).length >= 2;
}
const DANGER_NAMES = (SAFETY_LIST as { entries: { names: string[] }[] }).entries.flatMap((e) => e.names).map((n) => new RegExp(`(^|[^a-z0-9])${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i'));

/** The reader-facing disclaimer shown on health-sensitive reports. */
export const HEALTH_DISCLAIMER =
  'Health-related information, not medical advice. This report discusses medical or health claims for general interest. It has not been reviewed by a qualified medical professional, observational findings are not proof of cause or effect, and nothing here substitutes for professional diagnosis or treatment. Consult a licensed provider before acting on anything described.';
