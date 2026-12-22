export type Profile = {
  id: string;
  name: string;
  kind: 'person' | 'institution';
  status: string;
  short_bio: string | null;
  slug: string | null;
};
export type Pair = {
  left: Profile;
  right: Profile;
  kind: 'identity' | 'relationship';
  relation: string;
  detail: string;
  key: string;
  version: number;
  decision?: string;
};
export const choices = {
  identity: ['Keep distinct', 'Recommend merge', 'Needs research'],
  relationship: ['Documented', 'Suspected', 'Disputed', 'Needs research'],
};
export function normalized(name: string) {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
export function duplicatePairs(profiles: Profile[]) {
  const groups = new Map<string, Profile[]>();
  const pairs: { left: Profile; right: Profile; reason: string }[] = [];
  for (const p of [...profiles].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!p.name || p.status === 'archived') continue;
    const name = normalized(p.name);
    const words = name.split(' ');
    const signature =
      p.kind === 'person' && words.length > 1 && !/^[ivxlcdm]+$/.test(words.at(-1)!)
        ? [words[0], words.at(-1)].join(' ')
        : name.replace(/^(the )/, '').replace(/ (inc|llc|corp|corporation|ltd)$/, '');
    if (signature.length < 3) continue;
    const key = p.kind + signature;
    const group = groups.get(key) ?? [];
    for (const other of group)
      pairs.push({
        left: other,
        right: p,
        reason:
          normalized(other.name) === name
            ? 'Normalized name match'
            : p.kind === 'person'
              ? 'Same first and last name'
              : 'Similar organization name',
      });
    group.push(p);
    groups.set(key, group);
  }
  return pairs;
}
