/**
 * The one title a report goes by everywhere: page heading, browser tab, link previews, share text,
 * the reports list, search, people and institution pages (Mike, 25 Dec: the reports page said
 * "Tartaria: The Empire That Never Was" while the report is titled "The Map Label That Became a Myth").
 * The report's own title wins; the dossier `title` column and the topic are fallbacks only.
 */
export const REPORT_TITLE_SELECT = 'report_title:synthesized_output->>title';

export function reportTitle(d: {
  report_title?: string | null;
  synthesized_output?: { title?: string | null } | null;
  title?: string | null;
  topic?: string | null;
}): string {
  const t = d.synthesized_output?.title ?? d.report_title ?? d.title ?? d.topic ?? '';
  return t.replace(/\s+/g, ' ').trim();
}
