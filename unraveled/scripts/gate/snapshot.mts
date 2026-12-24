/**
 * Read-only snapshot of every published report, for the publishing gate.
 *
 *   npx tsx --env-file=.env.local scripts/gate/snapshot.mts
 *
 * Writes .gate/snapshot.json (gitignored). Only SELECTs; changes nothing live.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServerSupabaseClient } from '../../src/lib/supabase';
import { REPORT_COLUMNS } from '../../src/lib/gate/types';

const supabase = createServerSupabaseClient();
const { data, error } = await supabase
  .from('topic_dossiers')
  .select(REPORT_COLUMNS)
  .eq('published', true)
  .order('slug');
if (error) throw new Error(error.message);

mkdirSync('.gate', { recursive: true });
writeFileSync('.gate/snapshot.json', JSON.stringify({ taken_at: new Date().toISOString(), reports: data }, null, 1));
console.log(`snapshot: ${data.length} published reports -> .gate/snapshot.json`);
