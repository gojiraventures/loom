/**
 * Report type (Phase 4) — "fit the method to the question." Not every report is a
 * cross-cultural convergence study; a Tesla history or a Giza-scan science piece
 * must be judged by its own standard, and readers should see which standard. Each
 * report gets one type, shown on the page, with the method it's held to.
 */

export type ReportType = 'cross_cultural' | 'historical' | 'scientific' | 'people_institution';

export const REPORT_TYPES: ReportType[] = ['cross_cultural', 'historical', 'scientific', 'people_institution'];

export const REPORT_TYPE_LABEL: Record<ReportType, string> = {
  cross_cultural: 'Cross-cultural pattern',
  historical: 'Historical record',
  scientific: 'Scientific question',
  people_institution: 'People & institutions',
};

/** One-line statement of how this type of claim is weighed — shown to readers. */
export const REPORT_TYPE_METHOD: Record<ReportType, string> = {
  cross_cultural: 'Weighed by how many specific elements recur across unconnected traditions, and whether contact between them can or cannot explain the overlap.',
  historical: 'Weighed by documents, dates, and chain of custody.',
  scientific: 'Weighed by measurements, replication, and known physical mechanisms.',
  people_institution: 'Weighed by records, testimony, and confirmed relationships.',
};

export function isReportType(v: unknown): v is ReportType {
  return typeof v === 'string' && (REPORT_TYPES as string[]).includes(v);
}

export interface ClassifyInput {
  title: string;
  subtitle?: string | null;
  summary?: string | null;
  traditionsCount?: number;
  convergenceApplicable?: boolean;
}

/** Non-model shortcut: a scorable cross-tradition convergence study IS cross-cultural. */
function deterministicType(input: ClassifyInput): ReportType | null {
  if (input.convergenceApplicable && (input.traditionsCount ?? 0) >= 4) return 'cross_cultural';
  return null;
}

const SYSTEM = `You classify an investigation into exactly one TYPE, so it can be judged by the right standard:
- "cross_cultural": compares a motif/story across many unconnected cultures (flood, giants, dragons, tree of life).
- "historical": a documented historical episode or record (Tesla's papers, Operation Paperclip, MKUltra, Tartaria).
- "scientific": a measurable/empirical question (pyramid muon scans, the Shroud, heliotherapy, a drug's effect).
- "people_institution": centered on specific people or organizations and their relationships (a person's dossier, a corporate/agency network).
Return ONLY JSON: {"type":"cross_cultural|historical|scientific|people_institution"}`;

async function classifyModel(input: ClassifyInput): Promise<ReportType | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  try {
    const user = `Title: ${input.title}\nSubtitle: ${input.subtitle ?? ''}\nSummary: ${(input.summary ?? '').slice(0, 800)}`;
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.REPORT_TYPE_MODEL ?? 'gpt-4o-mini',
        messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }],
        response_format: { type: 'json_object' }, temperature: 0, max_tokens: 40,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    const d = await res.json() as { choices?: { message?: { content?: string } }[] };
    const t = JSON.parse(d.choices?.[0]?.message?.content ?? '{}')?.type;
    return isReportType(t) ? t : null;
  } catch {
    return null;
  }
}

/**
 * Classify a report's type. Cross-cultural is decided deterministically from the
 * convergence applicability; the other three come from a cheap model. Falls back
 * to 'historical' (the safest neutral default) if the model is unavailable.
 */
export async function classifyReportType(input: ClassifyInput): Promise<ReportType> {
  return deterministicType(input) ?? (await classifyModel(input)) ?? 'historical';
}
