import { it, expect, vi } from 'vitest';
import { drain, enqueue, stopBatch, type State, type Store } from './runner';

const items = ['first','second','third'].map(flagId => ({dossierId:'a', flagId, revision:'original'}));
function memory(): Store {
  let state: State | null = null;
  return {
    read: async () => structuredClone(state),
    append: async next => {
      if ((state?.version ?? 0) + 1 !== next.version) return false;
      state = structuredClone(next);
      return true;
    },
  };
}
const ok = () => Response.json({ok:true, revision:'next'});
it('admits only one simultaneous batch and one worker for each paid edit', async () => {
  const store = memory();
  const jobs = await Promise.all([enqueue(store,items),enqueue(store,items)]);
  expect(jobs.filter(Boolean)).toHaveLength(1);
  const apply = vi.fn(async () => ok());
  await Promise.all([drain(store,apply),drain(store,apply)]);
  expect(apply).toHaveBeenCalledTimes(3);
  expect(await store.read()).toMatchObject({phase:'finished',saved:3});
});
it('resumes from durable progress, propagating revisions only within the edited article', async () => {
  const store = memory();
  await enqueue(store,[items[0],items[1],{...items[2],dossierId:'b'}]);
  const time = vi.spyOn(Date,'now').mockReturnValue(100);
  try {
    await drain(store,async () => {time.mockReturnValue(200);return ok();},50);
    expect(await store.read()).toMatchObject({phase:'queued',saved:1});
    const seen: string[] = [];
    await drain(store,async item => {
      seen.push(item.revision!);
      return Response.json({error:'Unmatched'},{status:422});
    });
    expect(seen).toEqual(['next','original']);
    expect((await store.read())?.issues).toHaveLength(2);
  } finally { time.mockRestore(); }
});
it('honors a stop during an in-flight save and does not start the next one', async () => {
  const store = memory();
  const job = await enqueue(store,items);
  await drain(store,async () => {await stopBatch(store,job!.id);return ok();});
  expect(await store.read()).toMatchObject({phase:'stopped',saved:1});
});
it('stops a stale lock without spending another call or reporting a false success', async () => {
  const store = memory();
  const job = await enqueue(store,items);
  await store.append({...job!,phase:'working',changed:0,version:2});
  const apply=vi.fn();
  await drain(store,apply);
  expect(apply).not.toHaveBeenCalled();
  expect(await store.read()).toMatchObject({phase:'stopped',saved:0,issues:[{key:'a:first'}]});
});
