import { createHash } from 'node:crypto';
import catalog from './catalog.json';
export type Reference = {
  id: string;
  session_id: string;
  citation_type: string;
  citation_raw: string | null;
};
export type Candidate = { label: string; url?: string; detail: string };
export type Group = {
  key: string;
  type: string;
  title: string;
  forms: string[];
  ids: string[];
  sessions: string[];
  candidate?: Candidate;
};
export function referenceKey(type: string, raw: string) {
  let text = raw.trim();
  if (type === 'book')
    text =
      text
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/['’]/g, '')
        .replace(/[^\p{L}\p{N}_]+/gu, ' ')
        .trim() || text;
  if (type === 'doi') text = text.toLowerCase();
  return createHash('sha256')
    .update(type + '|' + text)
    .digest('hex');
}
export function groupReferences(rows: Reference[]) {
  const groups = new Map<string, Group>();
  for (const row of rows) {
    const raw = row.citation_raw || '';
    const key = referenceKey(row.citation_type, raw.trim() ? raw : row.id);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        type: row.citation_type,
        title: raw || 'Missing citation',
        forms: [],
        ids: [],
        sessions: [],
        candidate: (catalog as Record<string, Candidate>)[key],
      };
      groups.set(key, group);
    }
    group.ids.push(row.id);
    if (!group.forms.includes(raw)) group.forms.push(raw);
    if (!group.sessions.includes(row.session_id)) group.sessions.push(row.session_id);
  }
  return [...groups.values()].sort((a, b) => b.ids.length - a.ids.length || a.title.localeCompare(b.title));
}
