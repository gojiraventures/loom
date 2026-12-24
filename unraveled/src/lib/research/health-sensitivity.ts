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

/** The reader-facing disclaimer shown on health-sensitive reports. */
export const HEALTH_DISCLAIMER =
  'Health-related information, not medical advice. This report discusses medical or health claims for general interest. It has not been reviewed by a qualified medical professional, observational findings are not proof of cause or effect, and nothing here substitutes for professional diagnosis or treatment. Consult a licensed provider before acting on anything described.';
