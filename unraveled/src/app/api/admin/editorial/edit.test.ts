import { expect, it } from 'vitest';
import { locate, pending } from './edit';

const flag = { id:'f', type:'fact', severity:'high', section:'executive_summary', excerpt:'A (test).', issue:'', suggested_fix:'' };
it('preserves all surrounding text, punctuation and literal replacement characters', () => {
  const row = { executive_summary: 'Before A   (test). After' };
  const match = locate(row,flag);
  expect(match?.original).toBe('A   (test).');
  match?.replace('$& and $$');
  expect(row.executive_summary).toBe('Before $& and $$ After');
});
it('supports dotted names and nested fields without traversing arbitrary keys', () => {
  const row = {faith_perspectives:{'U.S. records':flag.excerpt},key_findings:[{finding:flag.excerpt}],other:flag.excerpt};
  expect(locate(row,{...flag,section:'faith_perspectives.U.S. records'})).toBeTruthy();
  expect(locate(row,{...flag,section:'key_findings.0.finding'})).toBeTruthy();
  expect(locate(row,{...flag,section:'other'})).toBeNull();
});
it('leaves missing, empty, and ambiguous excerpts unresolved', () => {
  const row = {key_findings:[{finding:flag.excerpt},{finding:flag.excerpt}], executive_summary:flag.excerpt.repeat(2)};
  expect(locate(row,flag)).toBeNull();
  expect(locate(row,{...flag,excerpt:' '})).toBeNull();
  expect(locate(row,{...flag,section:'key_findings'})).toBeNull();
  expect(locate(row,{...flag,excerpt:'gone'})).toBeNull();
});
it('excludes all closed decisions from fix counts', () => {
  expect([undefined,'pending','applied','resolved','dismissed'].map(status => pending({...flag,status})))
    .toEqual([true,true,false,false,false]);
});
