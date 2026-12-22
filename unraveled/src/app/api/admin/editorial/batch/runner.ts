export type Item = { dossierId: string; flagId: string; revision: string | null };
export type Progress = {
  id: string;
  started: number;
  phase: 'queued' | 'working' | 'stopping' | 'stopped' | 'finished';
  total: number;
  saved: number;
  issues: { key: string; reason: string }[];
};
export type State = Progress & { version: number; changed: number; items: Item[] };
export type Store = {
  read: () => Promise<State | null>;
  append: (next: State) => Promise<boolean>;
};
export const active = (s: Progress) => !['finished','stopped'].includes(s.phase);
export const completed = (s: Progress) => s.saved + s.issues.length;
export const keyOf = (item: Item) => item.dossierId + ':' + item.flagId;
export function progress(s: State): Progress {
  const {id,started,phase,total,saved,issues} = s;
  return {id,started,phase,total,saved,issues};
}

export async function enqueue(store: Store, items: Item[]) {
  const previous = await store.read();
  if (previous && active(previous)) return null;
  const state: State = {
    id:crypto.randomUUID(), changed: Date.now(), started: Date.now(), phase:'queued',
    items, saved:0, issues:[], total:items.length, version:(previous?.version ?? 0)+1,
  };
  return await store.append(state) ? state : null;
}

export async function stopBatch(store: Store, id: string) {
  for (let i=0; i<4; i++) {
    const s = await store.read();
    if (!s || s.id !== id) return null;
    if (!active(s) || s.phase === 'stopping') return s;
    const next: State = {...s,version:s.version+1,phase:s.phase === 'working' ? 'stopping' : 'stopped'};
    if (await store.append(next)) return next;
  }
  return null;
}

// Only the winner of the immutable claim can call the paid editor.
// An interrupted write is never replayed automatically.
export async function drain(store: Store, apply: (item: Item) => Promise<Response>, budgetMs = 155000) {
  const until = Date.now() + budgetMs;
  while (Date.now() < until) {
    const s = await store.read();
    if (!s || !active(s)) return;
    const index = completed(s);
    const item = s.items[index];
    const next: State = {...s,version:s.version+1,changed:Date.now()};
    if (s.phase !== 'queued') {
      if (Date.now() - s.changed < 360000) return;
      next.phase = 'stopped';
      next.issues = [...s.issues,{key:keyOf(item),reason:'Interrupted. Check the saved article before retrying.'}];
      await store.append(next);
      return;
    }
    next.phase = 'working';
    if (!await store.append(next)) return;
    let revision: string | undefined;
    let reason = 'Save not confirmed. Check the latest article before retrying.';
    try {
      const response = await apply(item);
      const data = await response.json();
      if (response.ok && data.ok && data.revision) revision = data.revision;
      else if (data.error) reason = String(data.error).slice(0,300);
    } catch { /* Keep the issue open. */ }
    for (;;) {
      const current = await store.read();
      if (!current || current.id !== s.id || completed(current) !== index ||
          !['working','stopping'].includes(current.phase)) return;
      const result: State = {
        ...current, version:current.version+1, changed:Date.now(),
        phase: index+1 === s.total ? 'finished' : current.phase === 'stopping' ? 'stopped' : 'queued',
      };
      if (revision) {
        result.saved++;
        result.items = current.items.map((other,i) =>
          i > index && other.dossierId === item.dossierId ? {...other,revision:revision!} : other);
      } else {
        result.issues = [...current.issues,{key:keyOf(item),reason}];
      }
      if (await store.append(result)) {
        if (!active(result)) return;
        break;
      }
      if (Date.now() >= until) return;
    }
  }
}
