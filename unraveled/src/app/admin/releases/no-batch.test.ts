import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Mike, 27 Dec: no "Approve all". Each release is approved on its own page after it has been opened,
// so a take-down-only version, a health report or anything unread can never be swept in.
describe('the approval screen has no batch approval', () => {
  const dir = join(__dirname);
  const files = [...readdirSync(dir).filter((f) => f.endsWith('.tsx')), ...readdirSync(join(dir, '[id]')).filter((f) => f.endsWith('.tsx')).map((f) => join('[id]', f))];
  it.each(files)('%s never calls release_batch or offers "Approve all"', (f) => {
    const src = readFileSync(join(dir, f), 'utf8');
    expect(src).not.toMatch(/rpc\(\s*'release_batch'/);
    expect(src).not.toMatch(/>\s*Approve all/);
    expect(src).not.toMatch(/BatchApprove/);
  });
});
