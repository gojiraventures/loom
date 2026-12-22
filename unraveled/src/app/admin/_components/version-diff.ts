export type Sections = Record<string, unknown>;
function object(value: unknown): value is Sections {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function readSnapshot(snapshot: Sections) {
  const sections: Sections = {};
  for (const [key, wrapper] of Object.entries(snapshot)) {
    const payload = object(wrapper) && 'content' in wrapper ? wrapper.content : wrapper;
    let value = object(payload) && 'text' in payload ? payload.text : payload;
    if (typeof value === 'string') {
      const raw = value
        .trim()
        .replace(/^\x60{3}(?:json)?\s*/i, '')
        .replace(/\s*\x60{3}$/, '');
      try {
        value = JSON.parse(raw);
      } catch {
        value = raw;
      }
    }
    sections[key] = object(value) && Object.hasOwn(value, key) ? value[key] : value;
  }
  return sections;
}

function visible(key: string) {
  return !['convergence_score', 'best_convergence_score', 'convergence_breakdown'].includes(key);
}
export function display(value: unknown, depth = 0): string {
  if (Array.isArray(value))
    return value.map((v, i) => i + 1 + '. ' + display(v, depth + 1)).join('\n\n') || 'Empty list';
  if (object(value))
    return (
      Object.keys(value)
        .filter(visible)
        .sort()
        .map((k) => '  '.repeat(depth) + k.replaceAll('_', ' ') + ' — ' + display(value[k], depth + 1))
        .join('\n') || 'Empty section'
    );
  return value == null ? 'Not recorded' : String(value);
}

export function compareSections(before: Sections, after: Sections) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter(visible).map((key) => {
    const left = display(before[key]),
      right = display(after[key]);
    const state = !Object.hasOwn(before, key)
      ? 'Only on right'
      : !Object.hasOwn(after, key)
        ? 'Only on left'
        : left === right
          ? 'Same'
          : 'Changed';
    return { key, left, right, state };
  });
}
