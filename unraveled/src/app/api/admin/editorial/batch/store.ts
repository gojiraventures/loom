import { createHmac } from 'node:crypto';
import { createServerSupabaseClient } from '@/lib/supabase';
import { applyFix } from '../apply';
import { drain, type Store, type State } from './runner';

const folder = 'editorial-runs-v1';
function sign(text: string) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw Error('Job authorization unavailable');
  return createHmac('sha256', secret).update(folder + text).digest('hex');
}

// Padded monotonic object names let concurrent workers compete for a single
// next version. Supabase rejects a second upload to the same path.
export function batchStore(): Store {
  const bucket = createServerSupabaseClient().storage.from('admin-article-history');
  return {
    async read() {
      const {data,error} = await bucket.list(folder,{limit:1,sortBy:{column:'name',order:'desc'}});
      if (error || !data) throw Error('Progress unavailable');
      if (!data.length) return null;
      const file = await bucket.download(folder + '/' + data[0].name);
      if (!file.data || file.error) throw Error('Batch unavailable');
      const {text,signature} = JSON.parse(await file.data.text());
      if (sign(text) !== signature) throw Error('Invalid job record');
      const state: State = JSON.parse(text);
      if (filename(state.version) !== data[0].name) throw Error('Invalid version');
      return state;
    },
    async append(state) {
      const text = JSON.stringify(state);
      const {error} = await bucket.upload(folder + '/' + filename(state.version),
        Buffer.from(JSON.stringify({text,signature:sign(text)})),{contentType:'application/json',upsert:false});
      if (!error) return true;
      if (/already exists|duplicate|conflict/i.test(error.message)) return false;
      throw Error('Could not save progress');
    },
  };
}
function filename(version: number) {
  return String(version).padStart(14,'0') + '.json';
}

export async function runEditorialBatch() {
  try {
    await drain(batchStore(), item => applyFix({...item, action:'auto'}));
  } catch (e) {
    console.error('Editorial batch paused', e instanceof Error ? e.message : 'Storage unavailable');
  }
}
