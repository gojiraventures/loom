// R58: every saved page in a folder must have a source entry for every #source-n link it shows.
//   npx tsx scripts/gate/check-page-anchors.mts <folder of saved pages>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { danglingSourceLinks } from '../../src/lib/gate/page-anchors';
const dir = process.argv[2];
let bad = 0;
const files = readdirSync(dir).filter((f) => f.endsWith('.html'));
for (const f of files) {
  const d = danglingSourceLinks(readFileSync(join(dir, f), 'utf8'));
  if (d.length) { bad++; console.log(`${f}: links with no source entry: ${d.join(', ')}`); }
}
console.log(`${files.length} pages checked, ${bad} with dead source links`);
process.exit(bad ? 1 : 0);
