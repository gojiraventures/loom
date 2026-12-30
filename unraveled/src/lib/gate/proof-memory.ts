/**
 * What the gate has already proved (R108 1). A cited part that both runs found supported by one source, with
 * its quotes found by code, and a source both runs matched to its citation, are saved and reused, so a proof
 * can't be undone by a coin toss. Each key holds everything the proof depends on: the sentence and part, the
 * source's link and citation, the text fetched, the proof quotes, the checker model and the question's wording.
 * Change any of them and the key changes, so the question is asked again. Keys hold text, never claim numbers.
 * Only passes are saved. A proof is used for PROOF_DAYS days.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUPPORT_SYSTEM, IDENTITY_SYSTEM } from './checker';

export const PROOF_DAYS = 60;
export interface ProofRecord { run: string; at: string }
export interface ProofMemory { get(key: string): ProofRecord | undefined; put(key: string, rec: ProofRecord): void; size(): number }
export interface SourceRef { url?: string | null; title?: string | null; author?: string | null; year?: number | string | null; page_or_section?: string | null }

const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 40);
const ws = (s: string) => s.replace(/\s+/g, ' ').trim();
const noMarkers = (s: string) => ws(s.replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, ''));
const cite = (s: SourceRef) => [s.url ?? null, s.title ?? null, s.author ?? null, s.year == null ? null : String(s.year), s.page_or_section ?? null];

export function claimProofKey(x: { sentence: string; part: string | null; source: SourceRef; text: string; proofQuotes: string[]; model: string; question?: string }): string {
  return `claim|${hash(['claim', noMarkers(x.sentence), x.part ? ws(x.part) : null, cite(x.source), hash(x.text), [...x.proofQuotes].sort(), x.model, x.question ?? SUPPORT_SYSTEM])}`;
}
export function identityProofKey(x: { source: SourceRef; text: string; model: string; question?: string }): string {
  return `identity|${hash(['identity', cite(x.source), hash(x.text), x.model, x.question ?? `${SUPPORT_SYSTEM}\n${IDENTITY_SYSTEM}`])}`;
}

/** A record still in date, or undefined. */
export function inDate(rec: ProofRecord | undefined, now = Date.now()): ProofRecord | undefined {
  return rec && now - Date.parse(rec.at) <= PROOF_DAYS * 864e5 ? rec : undefined;
}

/** Keys proved by both runs: the only ones that are saved. */
export function provedByBoth(a: { claims: string[]; identities: string[] }, b: { claims: string[]; identities: string[] }): string[] {
  const inB = new Set([...b.claims, ...b.identities]);
  return [...new Set([...a.claims, ...a.identities])].filter((k) => inB.has(k));
}

export function memoryMap(entries: [string, ProofRecord][] = []): ProofMemory & { keys(): string[] } {
  const m = new Map(entries);
  return { get: (k) => m.get(k), put: (k, r) => void m.set(k, r), size: () => m.size, keys: () => [...m.keys()] };
}

/** One file per proof, in `dir` (scripts: `.gate/proofs`). */
export function fileProofMemory(dir: string): ProofMemory {
  const file = (k: string) => join(dir, `${k.replace(/\|/g, '-')}.json`);
  return {
    get: (k) => (existsSync(file(k)) ? JSON.parse(readFileSync(file(k), 'utf8')) as ProofRecord : undefined),
    put: (k, r) => { mkdirSync(dir, { recursive: true }); writeFileSync(file(k), JSON.stringify({ ...r, key: k })); },
    size: () => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).length : 0),
  };
}

/** The line the release screen shows after the checker's name (R108 1). */
export function reuseLine(r: { claims: number; identities: number; runs: string[] } | undefined): string {
  if (!r || (!r.claims && !r.identities)) return 'nothing reused from earlier runs';
  return `reused ${r.claims} sentence proof${r.claims === 1 ? '' : 's'} and ${r.identities} source match${r.identities === 1 ? '' : 'es'} from ${r.runs.length === 1 ? 'run' : 'runs'} ${r.runs.join(', ')} (each kept up to ${PROOF_DAYS} days)`;
}
