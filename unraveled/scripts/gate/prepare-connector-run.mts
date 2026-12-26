/**
 * The standard way to run an approved content file on production (Mike, 26 Dec: "my part is only
 * reading the changes and saying go"). No password and no pasting: Claude loads the file through
 * the Supabase connector in pieces and runs it on the server as one all-or-nothing step.
 *
 *   npx tsx scripts/gate/prepare-connector-run.mts .gate/ship/<file>-content.guarded.sql <label> <out-dir>
 *
 * Writes <out-dir>/<label>_<n>.txt (pieces of at most 24,000 characters, split anywhere), and
 * <out-dir>/<label>_run.sql, and prints each piece's fingerprint. Then, with Mike's go:
 *   1. create schema gate_private; create table gate_private.sql_chunks (file, seq, body), RLS on,
 *      no access for anon or authenticated;
 *   2. insert each piece with $ck$…$ck$ quoting, returning its sha256; resend any piece that differs;
 *   3. check sha256 of string_agg(body order by seq) equals the approved file's fingerprint;
 *   4. run <label>_run.sql: it checks the fingerprint again and executes everything between the
 *      file's own `begin;` and `commit;` lines in one DO block, so all of it saves or none of it does,
 *      and every check inside the file (switches, counts, md5 guard) still runs;
 *   5. confirm in a separate query, then drop the table and schema;
 *   6. wait 60 seconds and run the live checks.
 * Tested on local Postgres: the approved file saves; one wrong character in one piece is refused
 * with nothing saved; a failing check inside the file rolls the whole run back.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [file, label, outDir] = process.argv.slice(2);
if (!file?.endsWith('-content.guarded.sql') || !label || !outDir) throw new Error('usage: prepare-connector-run.mts <…-content.guarded.sql> <label> <out-dir>');
const sql = readFileSync(file, 'utf8');
if (sql.includes('$ck$')) throw new Error('file contains the $ck$ quoting tag; pick another tag');
if (!sql.includes('\nbegin;\n') || !sql.includes('\ncommit;\n')) throw new Error('file has no begin;/commit; lines');
const INVISIBLE = new RegExp(`[${[0xa0, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x2028, 0x2029, 0xfeff, 0x09, 0x0d].map((c) => String.fromCharCode(c)).join('')}]`);
if (INVISIBLE.test(sql)) throw new Error('file contains invisible characters that cannot be retyped reliably');
const sha = createHash('sha256').update(sql).digest('hex');
mkdirSync(outDir, { recursive: true });
const pieces = sql.match(/[\s\S]{1,24000}/g)!;
pieces.forEach((p, i) => writeFileSync(join(outDir, `${label}_${i}.txt`), p));
const run = `do $run$
declare f text; b text; s int; e int;
begin
  select string_agg(body, '' order by seq) into f from gate_private.sql_chunks where file = '${label}';
  if f is null or encode(sha256(convert_to(f, 'UTF8')), 'hex') <> '${sha}' then raise exception 'reassembled file does not match the approved fingerprint'; end if;
  s := position(E'\\nbegin;\\n' in f);
  e := length(f) - position(reverse(E'\\ncommit;\\n') in reverse(f)) - length(E'\\ncommit;\\n') + 2;
  if s = 0 or e <= s then raise exception 'begin/commit lines not found'; end if;
  b := substring(f from s + length(E'\\nbegin;\\n') for e - (s + length(E'\\nbegin;\\n')));
  execute b;
end $run$;
`;
writeFileSync(join(outDir, `${label}_run.sql`), run);
console.log(JSON.stringify({ file, sha256: sha, chars: sql.length, pieces: pieces.map((p, i) => ({ i, chars: p.length, sha256: createHash('sha256').update(p).digest('hex').slice(0, 16) })) }, null, 1));
