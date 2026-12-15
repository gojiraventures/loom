// Run from the app directory. Compare with the same ESLint config on both sides.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ESLint } from 'eslint';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const paths = ['src', 'scripts'];
const changed = git('diff', '--name-only', '--relative', '--no-renames', '--diff-filter=AM', '-z', 'HEAD', '--', ...paths);
const added = git('ls-files', '--others', '--exclude-standard', '-z', '--', ...paths);
const files = new Set((changed + added).split('\0').filter(path => /\.[cm]?[jt]sx?$/.test(path)));
const untracked = new Set(added.split('\0'));
const staged = new Set(git('diff', '--cached', '--no-renames', '--name-only', '--relative', '--diff-filter=A', '-z', 'HEAD', '--', ...paths).split('\0'));
const eslint = new ESLint();
let existing = 0;
let failures = 0;

async function errors(filePath, source) {
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages.filter(m => m.severity === 2).map(m => ({
    key: JSON.stringify([m.ruleId, m.message.split('\n')[0], source.split('\n')[m.line - 1]?.trim()]),
    message: `${filePath}:${m.line}:${m.column} ${m.ruleId ?? 'parse'} ${m.message.split('\n')[0]}`,
  }));
}

for (const path of files) {
  const current = await errors(path, readFileSync(path, 'utf8'));
  if (!current.length) continue;
  const prior = untracked.has(path) || staged.has(path) ? [] : await errors(path, git('show', 'HEAD:./' + path));
  for (const error of current) {
    const index = prior.findIndex(p => p.key === error.key);
    if (index < 0) {
      console.error(error.message);
      failures++;
    } else {
      prior.splice(index, 1);
      existing++;
    }
  }
}
console.log(`ESLint checked ${files.size} changed files. ${failures} new errors, ${existing} pre-existing errors.`);
if (failures) process.exitCode = 1;
