import type { TriageFlag } from '@/lib/research/editorial/flag-triage';
export type Flag = Omit<TriageFlag, 'context'> & { severity: string; status?: string };
export function pending(flag: Flag) {
  return !flag.status || flag.status === 'pending';
}

// Only prose fields can be edited. Dictionary keys can contain literal periods.
export function locate(output: Record<string, unknown>, flag: Flag) {
  const excerpt = flag.excerpt?.trim();
  if (!excerpt || !flag.section || !output) return null;
  const matches: { context: string; original: string; replace: (text: string) => void }[] = [];
  const regex = new RegExp(excerpt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'g');
  function check(record: unknown, key: string) {
    if (!record || typeof record !== 'object' || !Object.hasOwn(record, key)) return;
    const obj = record as Record<string, unknown>;
    const context = obj[key];
    if (typeof context !== 'string') return;
    for (const match of context.matchAll(regex)) {
      const start = match.index!;
      matches.push({ context, original: match[0], replace(text) {
        obj[key] = context.slice(0, start) + text + context.slice(start + match[0].length);
      } });
    }
  }
  const [root, index, field, ...rest] = flag.section.split('.');
  if (['advocate_case', 'executive_summary', 'skeptic_case'].includes(flag.section)) check(output, root);
  if (['how_cultures_describe', 'faith_perspectives'].includes(root) && index)
    check(output[root], flag.section.slice(root.length + 1));
  const allowed = root === 'key_findings' ? ['finding'] : root === 'jaw_drop_layers' ? ['title','content']
    : root === 'legendary_patterns' ? ['pattern','notes'] : [];
  const rows = output[root];
  if (Array.isArray(rows) && !rest.length) {
    if (index === undefined) rows.forEach(row => allowed.forEach(key => check(row, key)));
    else if (/^\d+$/.test(index) && allowed.includes(field)) check(rows[Number(index)], field);
  }
  return matches.length === 1 ? matches[0] : null;
}
