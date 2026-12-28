/**
 * Every piece of text a reader can see on a report page, with where it shows.
 * Mirrors src/app/topics/[slug]/page.tsx and TopFindings: if the page renders
 * it, the gate checks it. Fields the page does not render (faith_perspectives,
 * legendary_patterns, circumstantial_convergence) are not listed.
 */
import type { ReportRow } from './types';
import { overviewFindingCount } from './overview-count';

export type FieldRole =
  | 'title' | 'heading' | 'intro' | 'body' | 'pullquote' | 'summary' | 'list_item'
  | 'culture' | 'connector' | 'question';

export interface Field {
  path: string;
  where: string;
  role: FieldRole;
  text: string;
  /** For headings, pull quotes and overview explanations: the body they sit on. */
  pairedBody?: string;
  /** Culture name for culture entries. */
  culture?: string;
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Same filter as TopFindings.isMetaToolFinding: these never show in the overview. */
function hiddenFromOverview(l: { title?: string; evidence_hook?: string }): boolean {
  const n = `${l.title ?? ''} ${l.evidence_hook ?? ''}`.toLowerCase();
  return ['research tool', 'automated research', 'refused the assignment', 'formal refusal', 'mythology cluster'].some((s) => n.includes(s));
}

export function readerFields(r: ReportRow): Field[] {
  const o = r.synthesized_output;
  const out: Field[] = [];
  const add = (f: Field) => { if (f.text.trim()) out.push(f); };

  add({ path: 'title', where: 'Title', role: 'title', text: str(o.title) || r.title });
  add({ path: 'subtitle', where: 'Subtitle', role: 'title', text: str(o.subtitle) });

  // Overview: the intro falls back to quick brief, then the first 3 summary paragraphs.
  const intro = r.overview_summary ?? r.quick_brief ?? str(o.executive_summary).split('\n\n').slice(0, 3).join('\n\n');
  add({ path: r.overview_summary ? '@overview_summary' : r.quick_brief ? '@quick_brief' : 'executive_summary', where: 'Intro (overview)', role: 'intro', text: intro });
  add({ path: '@origin_context', where: 'Origin context (overview)', role: 'body', text: str(r.origin_context) });
  add({ path: '@narrative_bridge', where: 'Lead-in to the evidence (overview)', role: 'connector', text: str(r.narrative_bridge) });

  const layers = o.jaw_drop_layers ?? [];
  const top = layers.map((l, i) => ({ l, i })).filter(({ l }) => !hiddenFromOverview(l)).slice(0, overviewFindingCount(r));
  top.forEach(({ l, i }, n) => {
    const shown = r.overview_findings?.[i];
    if (shown) add({ path: `@overview_findings.${i}`, where: `Overview finding ${n + 1}: explanation under "${l.title}"`, role: 'summary', text: shown, pairedBody: `${l.title}\n\n${l.content}` });
    const conn = n < top.length - 1 ? r.finding_connectors?.[n] : undefined;
    if (conn) add({ path: `@finding_connectors.${n}`, where: `Overview: connector after finding ${n + 1}`, role: 'connector', text: conn });
  });

  layers.forEach((l, i) => {
    add({ path: `jaw_drop_layers.${i}.title`, where: `Finding ${i + 1} heading`, role: 'heading', text: str(l.title), pairedBody: str(l.content) });
    add({ path: `jaw_drop_layers.${i}.content`, where: `Finding ${i + 1} text`, role: 'body', text: str(l.content) });
    add({ path: `jaw_drop_layers.${i}.evidence_hook`, where: `Finding ${i + 1} pull quote`, role: 'pullquote', text: str(l.evidence_hook), pairedBody: str(l.content) });
  });

  add({ path: '@debate_intro', where: 'Debate intro (overview)', role: 'connector', text: str(r.debate_intro) });
  add({ path: '@overview_advocate_summary', where: 'Debate teaser: case for', role: 'summary', text: str(r.overview_advocate_summary), pairedBody: str(o.advocate_case) });
  add({ path: '@overview_skeptic_summary', where: 'Debate teaser: case against', role: 'summary', text: str(r.overview_skeptic_summary), pairedBody: str(o.skeptic_case) });
  (r.section_transitions ?? []).slice(0, 2).forEach((t, i) => add({ path: `@section_transitions.${i}`, where: `Overview transition ${i + 1}`, role: 'connector', text: str(t) }));

  // Sections added by a reader plan show in both views, before the debate: checked like any other text.
  (r.added_sections ?? []).forEach((x, i) => {
    if (x.place !== 'in_cultures') add({ path: `@added_sections.${i}.title`, where: `Added section ${i + 1} heading`, role: 'heading', text: str(x.title), pairedBody: str(x.text) });
    add({ path: `@added_sections.${i}.text`, where: `Added section ${i + 1}: "${str(x.title)}"`, role: 'body', text: str(x.text) });
  });

  // Deep view
  add({ path: '@driving_question', where: 'Driving question', role: 'question', text: str(r.driving_question) });
  if (r.quick_brief) add({ path: '@quick_brief', where: 'Quick brief', role: 'summary', text: r.quick_brief });
  add({ path: 'executive_summary', where: 'Research summary', role: 'body', text: str(o.executive_summary) });
  add({ path: 'advocate_case', where: 'Case for', role: 'body', text: str(o.advocate_case) });
  add({ path: 'skeptic_case', where: 'Case against', role: 'body', text: str(o.skeptic_case) });
  add({ path: 'debate_note', where: 'Debate note', role: 'body', text: str(o.debate_note) });

  const wis = o.where_it_stands;
  if (wis) for (const k of ['agreed', 'disputed', 'unresolved', 'would_settle'] as const) {
    (wis[k] ?? []).forEach((t, i) => add({ path: `where_it_stands.${k}.${i}`, where: `Where it stands (${k.replace('_', ' ')}) item ${i + 1}`, role: 'list_item', text: str(t) }));
  }
  (o.key_findings ?? []).forEach((k, i) => add({ path: `key_findings.${i}.finding`, where: `Key finding ${i + 1}`, role: 'list_item', text: str(k?.finding) }));
  for (const [name, text] of Object.entries(o.how_cultures_describe ?? {})) {
    add({ path: `how_cultures_describe.${name}`, where: `How cultures describe it: ${name}`, role: 'culture', text: str(text), culture: name });
  }
  (o.open_questions ?? []).forEach((q, i) => add({ path: `open_questions.${i}`, where: `Open question ${i + 1}`, role: 'question', text: str(q) }));

  for (const c of r.selected_components ?? []) {
    if (c.enabled === false) continue;
    const d = (c.data ?? {}) as Record<string, unknown>;
    if (c.id === 'tradition_deep_dive') {
      ((d.traditions ?? []) as { name?: string; narrative?: string }[]).forEach((t, i) =>
        add({ path: `@components.tradition_deep_dive.${i}`, where: `Tradition deep dive: ${t.name ?? i + 1}`, role: 'culture', text: str(t.narrative), culture: t.name }));
    }
    if (c.id === 'debate_simulator') {
      for (const side of ['advocate', 'skeptic']) {
        const paras = ((d[side] as { paragraphs?: string[] } | undefined)?.paragraphs ?? []);
        if (paras.length) add({ path: `@components.debate_simulator.${side}`, where: `Debate simulator (${side})`, role: 'body', text: paras.join('\n\n') });
      }
    }
  }
  return out;
}
