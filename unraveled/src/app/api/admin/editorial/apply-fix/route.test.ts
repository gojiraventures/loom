import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

const mocks = vi.hoisted(() => ({read: vi.fn(), write: vi.fn(), triage: vi.fn(), refresh: vi.fn()}));
vi.mock('@/lib/auth', () => ({requireAdmin: async () => ({error:null})}));
vi.mock('@/lib/supabase', () => ({createServerSupabaseClient: () => ({
  from: () => ({select: () => ({eq: () => ({single: mocks.read})})}),
})}));
vi.mock('@/app/api/admin/dossier/archive', () => ({saveArticle: mocks.write}));
vi.mock('@/lib/research/editorial/flag-triage', () => ({triageFlags:mocks.triage}));
vi.mock('next/cache', () => ({revalidatePath:mocks.refresh}));

const flag = {id:'f', excerpt:'here', section:'executive_summary', status:'pending'};
const article = {id:'d', topic:'T', slug:'example', published:true, updated_at:'v1',
  synthesized_output:{executive_summary:'Edit here only.'},editorial_review:{flags:[flag]}};
function run(action:string, options = {}) {
  return POST(new Request('https://example.org',{method:'POST',
    body:JSON.stringify({action, dossierId:'d', flagId:'f',revision:'v1',...options})}));
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.read.mockResolvedValue({data:article});
  mocks.write.mockResolvedValue({error:null,data:{updated_at:'v2'}});
  mocks.triage.mockResolvedValue([{verdict:'apply',fix:'there'}]);
});
it('previews without writing and saves the accepted wording without regenerating', async () => {
  const preview = await (await run('preview')).json();
  expect(preview.replacement).toBe('there');
  expect(mocks.write).not.toHaveBeenCalled();
  const result = await run('apply',{original:preview.original,replacement:'this $&'});
  expect((await result.json()).revision).toBe('v2');
  expect(mocks.triage).toHaveBeenCalledTimes(1);
  expect(mocks.write.mock.calls[0][2].synthesized_output.executive_summary).toBe('Edit this $& only.');
  expect(article.synthesized_output.executive_summary).toBe('Edit here only.');
  expect(mocks.refresh).toHaveBeenCalledWith('/topics/example');
});
it('leaves rejected and unchanged replacements open', async () => {
  mocks.triage.mockResolvedValueOnce([{verdict:'reject',fix:null}]);
  expect((await run('auto')).status).toBe(422);
  expect((await run('apply',{original:'here',replacement:'here'})).status).toBe(422);
  expect(mocks.write).not.toHaveBeenCalled();
});
it('does not process stale requests or duplicate approvals', async () => {
  expect((await run('auto',{revision:'v0'})).status).toBe(409);
  mocks.read.mockResolvedValueOnce({data:{...article,editorial_review:{flags:[{...flag,status:'resolved'}]}}});
  expect((await run('auto')).status).toBe(409);
  expect(mocks.triage).not.toHaveBeenCalled();
  expect(mocks.write).not.toHaveBeenCalled();
});
it('reports a failed save and never refreshes the public page on failure', async () => {
  mocks.write.mockResolvedValueOnce({error:{message:'Conflict',status:409}});
  expect((await run('auto')).status).toBe(409);
  expect(mocks.refresh).not.toHaveBeenCalled();
});
it('dismisses without editing the article', async () => {
  expect((await run('dismiss')).ok).toBe(true);
  expect(mocks.write.mock.calls[0][2].synthesized_output).toBeUndefined();
  expect(mocks.triage).not.toHaveBeenCalled();
});
