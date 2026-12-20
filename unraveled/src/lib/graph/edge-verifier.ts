/**
 * Independent cross-family verification of proposed knowledge-graph edges.
 *
 * The edges are PROPOSED by Claude (sonnet). This verifier is Gemini — a
 * different model family — so it's a genuine second opinion, not the proposer
 * rubber-stamping itself. It reads ONLY the attached evidence quotes and judges
 * three things per edge: is the relationship real, is the DIRECTION right, is
 * the status (documented/suspected/disputed) correct. An edge auto-approves
 * only when the verifier confirms it; this is what makes bulk auto-approval
 * trustworthy instead of a blind gate-off.
 *
 * Strict by design: "when in doubt, reject." A rejected edge never reaches the
 * public graph.
 */

import { queryGemini } from '@/lib/research/llm/gemini';
import type { EpistemicStatus } from './edge-provenance';

export interface VerifyCandidate {
  subject: string;
  subject_type: 'person' | 'institution';
  relationship_type: string;
  object: string;
  object_type: 'person' | 'institution';
  epistemic_status: EpistemicStatus;
  evidence_quotes: string[];
}

export interface EdgeVerdict {
  verdict: 'confirm' | 'flip' | 'reject';
  /** Verifier's corrected status (may differ from the proposed one). */
  status: EpistemicStatus | null;
  reason: string;
}

const SYSTEM = `You are an independent fact-checker verifying relationships in a knowledge graph.
You did NOT create these relationships. Your job is to check each one STRICTLY against the quoted evidence provided — nothing else.
Approve only what the evidence clearly supports. When in doubt, reject. Return ONLY valid JSON, no prose.`;

/**
 * Reading convention given to the verifier so its direction judgments are
 * correct: "subject —[type]→ object" means the subject is the one doing/holding
 * the relation toward the object (subject mentored object; subject influenced
 * object; subject funded object; subject employed object; person is member of
 * institution; etc.).
 */
function buildPrompt(topic: string, candidates: VerifyCandidate[]): string {
  const list = candidates.map((c, i) => {
    const quotes = c.evidence_quotes.length
      ? c.evidence_quotes.map((q) => `      - "${q.slice(0, 300)}"`).join('\n')
      : '      (no evidence quotes)';
    return `[${i}] ${c.subject} (${c.subject_type}) —[${c.relationship_type}]→ ${c.object} (${c.object_type})  | claimed status: ${c.epistemic_status}\n    evidence:\n${quotes}`;
  }).join('\n\n');

  return `Topic: "${topic}"

Reading: "subject —[type]→ object" means the subject does/holds the relation toward the object
(e.g. mentor = subject mentored object; influenced = subject influenced object; funded = subject funded object;
member = the person is a member of the institution).

For each candidate, decide using ONLY the quoted evidence:
- "confirm": the evidence clearly supports the relationship AND the direction is correct AND the status fits.
- "flip": the relationship is real but the DIRECTION is reversed (subject and object should be swapped). Only valid when both endpoints are the same type.
- "reject": the evidence does not clearly support the relationship, the entities aren't really related this way, or there is no usable evidence.

Also return the correct status from the evidence: "documented" (stated as established fact), "suspected" (alleged/reported/claimed), "disputed" (sources conflict).

Candidates:
${list}

Return a JSON array with exactly one object per candidate, in order:
[{"i": 0, "verdict": "confirm" | "flip" | "reject", "status": "documented" | "suspected" | "disputed", "reason": "one short clause"}]`;
}

function parseVerdicts(text: string, n: number): EdgeVerdict[] {
  const out: EdgeVerdict[] = Array.from({ length: n }, () => ({
    verdict: 'reject' as const, status: null, reason: 'no verdict returned',
  }));
  let cleaned = text.replace(/^```json\n?/, '').replace(/^```\n?/, '').trim();
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end < start) return out;
  let arr: unknown;
  try { arr = JSON.parse(cleaned.slice(start, end + 1)); } catch { return out; }
  if (!Array.isArray(arr)) return out;
  for (const item of arr) {
    const i = typeof item?.i === 'number' ? item.i : -1;
    if (i < 0 || i >= n) continue;
    const verdict = ['confirm', 'flip', 'reject'].includes(item?.verdict) ? item.verdict : 'reject';
    const status = ['documented', 'suspected', 'disputed'].includes(item?.status) ? item.status : null;
    out[i] = { verdict, status, reason: typeof item?.reason === 'string' ? item.reason.slice(0, 200) : '' };
  }
  return out;
}

/** Verify a batch of candidate edges. Returns verdicts aligned by index. */
export async function verifyEdges(topic: string, candidates: VerifyCandidate[]): Promise<EdgeVerdict[]> {
  if (candidates.length === 0) return [];
  const res = await queryGemini({
    provider: 'gemini',
    systemPrompt: SYSTEM,
    userPrompt: buildPrompt(topic, candidates),
    jsonMode: true,
    maxTokens: 4096,
    temperature: 0,
  });
  return parseVerdicts(res.text, candidates.length);
}
