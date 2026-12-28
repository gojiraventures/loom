/**
 * Safe removals: hide, never delete.
 *
 * planHides turns a gate result into a hide list, limited to what Mike listed
 * on 24 Dec: leaked notes, the AI speaking as a people, culture entries with no
 * source, and links proven to go to the wrong work. (Scores are never shown, and
 * "What the Pipeline Found" is a page heading, so both are handled for every
 * report.) applyHides returns a filtered copy for the page to render; the stored
 * report is untouched, so every hide can be undone by removing it from the list.
 */
import { leakIn } from './code-checks';
import { readerFields } from './fields';
import { citations, sentences, wordCount } from './text';
import { overviewFindingCount } from './overview-count';
export { overviewFindingCount };
import type { AddedSection, CheckId, GateResult, ReportRow } from './types';

export interface Hide {
  kind: 'field' | 'sentence' | 'link';
  /** Field path, as the gate reports it. */
  path: string;
  /** For a sentence: the exact sentence hidden. */
  text?: string;
  why: CheckId;
  reason: string;
}

/** Same filter as the overview (TopFindings): these findings are never shown there. */
function isMetaToolFinding(l: { title?: string; evidence_hook?: string }): boolean {
  const n = `${l.title ?? ''} ${l.evidence_hook ?? ''}`.toLowerCase();
  return ['research tool', 'automated research', 'refused the assignment', 'formal refusal', 'mythology cluster'].some((s) => n.includes(s));
}

/** A tradition's name without its bracketed detail, for matching across lists. */
export const baseName = (t: string) => t.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();

/** Base names of the culture entries a hide list hides (for lists kept outside the report, e.g. map data). */
export function hiddenCultureBases(hides: Hide[]): Set<string> {
  return new Set(hides.filter((h) => h.kind === 'field' && h.path.startsWith('how_cultures_describe.')).map((h) => baseName(h.path.slice(22))));
}

const isCulture = (p: string) => p.startsWith('how_cultures_describe.') || p.startsWith('@components.tradition_deep_dive.');

export function planHides(r: ReportRow, g: GateResult): Hide[] {
  const out: Hide[] = [];
  const fields = readerFields(r);
  const has = (h: Hide) => out.some((x) => x.kind === h.kind && x.path === h.path && x.text === h.text);
  const add = (h: Hide) => { if (!has(h)) out.push(h); };
  for (const b of g.blockers) {
    if ((b.check === 'first_person' || b.check === 'missing_citation') && isCulture(b.path)) {
      add({ kind: 'field', path: b.path, why: b.check, reason: b.reason });
    } else if (b.check === 'leaked_notes') {
      const f = fields.find((x) => x.path === b.path);
      if (!f) continue;
      for (const s of sentences(f.text).filter((s) => leakIn(s))) add({ kind: 'sentence', path: b.path, text: s, why: b.check, reason: b.reason });
    } else if (b.check === 'cut_off' && b.reason.startsWith('The text starts mid-sentence')) {
      const f = fields.find((x) => x.path === b.path);
      const first = f && sentences(f.text)[0];
      if (first) add({ kind: 'sentence', path: b.path, text: first, why: b.check, reason: b.reason });
    } else if (b.check === 'wrong_source' && b.reason.startsWith('The link goes to a different work')) {
      add({ kind: 'link', path: b.path, why: b.check, reason: b.reason });
    }
  }
  return out;
}

/** Removes exact sentences from a text, tidying spaces and empty paragraphs. */
function withoutSentences(text: string, hidden: string[]): string {
  return text.split(/\n\s*\n/)
    .map((para) => sentences(para).filter((s) => !hidden.includes(s)).join(' ').trim())
    .filter(Boolean)
    .join('\n\n');
}

type Obj = Record<string, unknown>;

/**
 * Raw markdown readers should never see. A bold-only first paragraph is a title
 * line ("**The Great Flood: …**") and is dropped; other bold-only paragraphs
 * are kept as plain text; emphasis markers are removed.
 */
export function cleanMarkdown(text: string): string {
  if (!/\*\*|__/.test(text)) return text;
  return text.split(/\n\s*\n/)
    .filter((p, i) => !(i === 0 && /^\s*(\*\*|__)[^*_]+\1\s*$/.test(p)))
    .map((p) => p.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/\*\*/g, ''))
    .join('\n\n');
}

function cleanAll(v: unknown): unknown {
  if (typeof v === 'string') return cleanMarkdown(v);
  if (Array.isArray(v)) return v.map(cleanAll);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'url' ? x : cleanAll(x)]));
  return v;
}

/** A filtered copy of the report for readers. Never mutates `r`. */
export function applyHides(r: ReportRow, hides: Hide[]): ReportRow {
  const c = structuredClone(r);
  const o = c.synthesized_output as unknown as Obj;

  // Scores are never shown to readers.
  for (const k of c.synthesized_output.key_findings ?? []) delete (k as Obj).confidence;

  // Sentences first, while paths still point at the original positions.
  const bySentence = new Map<string, string[]>();
  for (const h of hides.filter((h) => h.kind === 'sentence')) bySentence.set(h.path, [...(bySentence.get(h.path) ?? []), h.text!]);
  const emptied = new Set<string>();
  for (const [path, hidden] of bySentence) {
    const get = textAt(c, path);
    if (get == null) continue;
    const next = withoutSentences(get, hidden);
    setTextAt(c, path, next);
    if (!next.trim()) emptied.add(path);
  }

  // Whole fields: culture entries, and anything a sentence hide left empty.
  const fieldPaths = new Set([...hides.filter((h) => h.kind === 'field').map((h) => h.path), ...emptied]);
  const cultures = o.how_cultures_describe as Record<string, string>;
  const goneNames = new Set<string>();
  for (const p of fieldPaths) if (p.startsWith('how_cultures_describe.')) { const n = p.slice('how_cultures_describe.'.length); delete cultures[n]; goneNames.add(n); }

  // A whole debate panel (both sides) switched off.
  const ds = c.selected_components?.find((x) => x.id === 'debate_simulator');
  if (ds && fieldPaths.has('@components.debate_simulator')) ds.enabled = false;

  const dd = c.selected_components?.find((x) => x.id === 'tradition_deep_dive');
  if (dd?.data) {
    const d = dd.data as { traditions?: unknown[] };
    const all = (d.traditions ?? []) as { name?: string }[];
    all.forEach((t, i) => { if (fieldPaths.has(`@components.tradition_deep_dive.${i}`) && t.name) goneNames.add(t.name); });
    d.traditions = all.filter((_, i) => !fieldPaths.has(`@components.tradition_deep_dive.${i}`));
  }
  // A tradition whose entries are all hidden is no longer one the page analyses (header
  // list, keywords, shared-elements grid). Names match on their base ("Narrangga" =
  // "Narrangga (Aboriginal Australian)"); a switched-off deep dive shows nothing.
  // Single rows of the shared-elements grid, and single names in the analysed list
  // (it feeds the page keywords and tags), hidden by their stored index.
  const so = c.synthesized_output;
  (so.traditions_analyzed ?? []).forEach((t, i) => { if (fieldPaths.has(`traditions_analyzed.${i}`)) goneNames.add(t); });
  so.shared_elements_matrix = (so.shared_elements_matrix ?? []).filter((_, i) => !fieldPaths.has(`shared_elements_matrix.${i}`));
  const shownDeep = dd?.enabled === false ? [] : ((dd?.data as { traditions?: { name?: string }[] } | undefined)?.traditions ?? []).map((t) => t.name ?? '');
  const stillShown = new Set([...Object.keys(cultures), ...shownDeep].map(baseName));
  const goneBases = new Set([...goneNames].map(baseName));
  const gone = (t: string) => goneBases.has(baseName(t)) && !stillShown.has(baseName(t));
  c.synthesized_output.traditions_analyzed = (c.synthesized_output.traditions_analyzed ?? []).filter((t) => !gone(t));
  c.synthesized_output.shared_elements_matrix = (c.synthesized_output.shared_elements_matrix ?? [])
    .map((e) => ({ ...e, traditions: Object.fromEntries(Object.entries(e.traditions ?? {}).filter(([t]) => !gone(t))) }))
    .filter((e) => Object.values(e.traditions).filter(Boolean).length >= 2);

  // Every other hidden field (Mike, 27 Dec: a hide must remove the text and leave no empty box).
  // List items leave their list; overview explanations and connectors become missing, keeping their
  // place so each still pairs with its finding (the page falls back to the finding's own text, or a
  // rule); short-page fields become missing; any other text becomes empty and is not rendered.
  const HANDLED = /^(how_cultures_describe\.|@components\.|traditions_analyzed\.\d+$|shared_elements_matrix\.\d+$|jaw_drop_layers\.\d+\.content$)/;
  const dropItems = new Map<string, Set<number>>();
  for (const p of fieldPaths) {
    if (HANDLED.test(p)) continue;
    const root = /^@([a-z_]+)(?:\.(\d+))?$/.exec(p);
    if (root) {
      const top = c as unknown as Obj;
      if (root[2] == null) top[root[1]] = null;
      else if (Array.isArray(top[root[1]])) (top[root[1]] as unknown[])[Number(root[2])] = null;
      continue;
    }
    const kf = /^key_findings\.(\d+)\.finding$/.exec(p);
    const item = kf ? ['key_findings', kf[1]] : /^((?:where_it_stands\.[a-z_]+)|open_questions|powerful_open_questions)\.(\d+)$/.exec(p)?.slice(1, 3);
    if (item) { const set = dropItems.get(item[0]) ?? new Set<number>(); set.add(Number(item[1])); dropItems.set(item[0], set); continue; }
    if (textAt(c, p) != null) setTextAt(c, p, '');
  }
  for (const [listPath, idx] of dropItems) {
    let parent: unknown = o;
    for (const k of listPath.split('.')) parent = parent == null ? undefined : (parent as Obj)[k];
    if (!Array.isArray(parent)) continue;
    const kept = parent.filter((_, i) => !idx.has(i));
    parent.length = 0; parent.push(...kept);
  }

  // A finding whose text is gone is hidden whole, with its overview explanation.
  const goneLayers = new Set([...fieldPaths].map((p) => /^jaw_drop_layers\.(\d+)\.content$/.exec(p)?.[1]).filter(Boolean).map(Number));
  if (goneLayers.size) {
    c.synthesized_output.jaw_drop_layers = c.synthesized_output.jaw_drop_layers.filter((_, i) => !goneLayers.has(i));
    if (c.overview_findings) c.overview_findings = c.overview_findings.filter((_, i) => !goneLayers.has(i));
  }

  // Links proven to go to the wrong work: keep the citation, hide the link.
  for (const h of hides.filter((h) => h.kind === 'link')) {
    const i = Number(/^sources\.(\d+)\.url$/.exec(h.path)?.[1]);
    const s = c.synthesized_output.sources?.[i];
    if (s) s.url = null;
  }
  // One source behind a whole culture entry: cite it once, at the end.
  const cultureMap = c.synthesized_output.how_cultures_describe;
  for (const [k, v] of Object.entries(cultureMap)) cultureMap[k] = citeOnce(v);
  return cleanAll(c) as ReportRow;
}

const MARKERS = /\s*\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g;

/** "A.[2] B.[2] C.[2]" becomes "A. B. C.[2]" when every sentence cites the same single source. */
export function citeOnce(text: string): string {
  const ss = sentences(text);
  const sets = ss.map((x) => [...x.matchAll(MARKERS)].map((m) => m[1]).join('|'));
  if (ss.length < 2 || sets.some((m) => !m) || new Set(sets).size !== 1 || sets[0].includes('|') || /[,–-]/.test(sets[0])) return text;
  return `${ss.map((x) => x.replace(MARKERS, '')).join(' ')}[${sets[0]}]`;
}

/** Text at a gate field path, or null. */
/** A deep-dive narrative or one side of the debate panel ("@components.tradition_deep_dive.3", "@components.debate_simulator.advocate"). */
function componentText(r: ReportRow, path: string): { get: () => string | null; set: (t: string) => void } | null {
  const m = /^@components\.(tradition_deep_dive|debate_simulator)\.(\w+)$/.exec(path);
  if (!m) return null;
  const c = r.selected_components?.find((x) => x.id === m[1]);
  const d = (c?.data ?? {}) as Obj;
  if (m[1] === 'tradition_deep_dive') {
    const t = ((d.traditions ?? []) as Obj[])[Number(m[2])];
    return { get: () => (typeof t?.narrative === 'string' ? t.narrative : null), set: (x) => { if (t) t.narrative = x; } };
  }
  const side = d[m[2]] as { paragraphs?: string[] } | undefined;
  return {
    get: () => (side?.paragraphs?.length ? side.paragraphs.join('\n\n') : null),
    set: (x) => { if (side) side.paragraphs = x.split(/\n\n+/).map((p) => p.trim()).filter(Boolean); },
  };
}

export function textAt(r: ReportRow, path: string): string | null {
  const o = r.synthesized_output as unknown as Obj;
  const comp = componentText(r, path);
  if (comp) return comp.get();
  const sec = /^@added_sections\.(\d+)\.(title|text)$/.exec(path);
  if (sec) return r.added_sections?.[Number(sec[1])]?.[sec[2] as 'title' | 'text'] ?? null;
  if (path.startsWith('@')) {
    const m = /^@([a-z_]+)(?:\.(\d+))?$/.exec(path);
    if (!m) return null;
    const v = (r as unknown as Obj)[m[1]];
    const t = m[2] != null && Array.isArray(v) ? v[Number(m[2])] : v;
    return typeof t === 'string' ? t : null;
  }
  if (path.startsWith('how_cultures_describe.')) return (o.how_cultures_describe as Obj)[path.slice(22)] as string ?? null;
  let cur: unknown = o;
  for (const k of path.split('.')) cur = cur == null ? undefined : (cur as Obj)[/^\d+$/.test(k) ? Number(k) : k];
  return typeof cur === 'string' ? cur : null;
}

function setTextAt(r: ReportRow, path: string, text: string): void {
  const o = r.synthesized_output as unknown as Obj;
  const comp = componentText(r, path);
  if (comp) { comp.set(text); return; }
  const sec = /^@added_sections\.(\d+)\.(title|text)$/.exec(path);
  if (sec) { const x = r.added_sections?.[Number(sec[1])]; if (x) x[sec[2] as 'title' | 'text'] = text; return; }
  if (path.startsWith('@')) {
    const m = /^@([a-z_]+)(?:\.(\d+))?$/.exec(path)!;
    const root = r as unknown as Obj;
    if (m[2] != null && Array.isArray(root[m[1]])) (root[m[1]] as unknown[])[Number(m[2])] = text; else root[m[1]] = text;
    return;
  }
  if (path.startsWith('how_cultures_describe.')) { (o.how_cultures_describe as Obj)[path.slice(22)] = text; return; }
  const keys = path.split('.');
  let cur = o as Obj;
  for (const k of keys.slice(0, -1)) cur = cur[/^\d+$/.test(k) ? Number(k) : k] as Obj;
  const last = keys[keys.length - 1];
  cur[/^\d+$/.test(last) ? Number(last) : last] = text;
}

/** Words of report text a reader can see (title, intro, findings, cases, cultures, lists). */
export function visibleWords(r: ReportRow): number {
  return readerFields(r).reduce((n, f) => n + wordCount(f.text), 0);
}

/**
 * Verified repairs for the preview: a culture entry rewritten from its source
 * (each sentence checked by the independent checker), a corrected citation or a
 * real link, an added source. Returns a copy; the stored report is untouched.
 * None of this is live until it passes the gate and Mike approves it.
 */
export type Edit =
  | { kind: 'culture'; from: string; to?: string; text: string; first?: boolean }
  /** Exact words in one field replaced (or removed when `to` is ''). The target must exist. */
  /** `note`: the removed text is an inserted editor or AI note, so nothing after it can refer back to it. */
  | { kind: 'text'; path: string; from: string; to: string; note?: boolean }
  /** Text written into a field that is empty (e.g. a missing short-page summary). Refuses to overwrite. */
  | { kind: 'set'; path: string; to: string }
  /** One item removed from a list on the dossier row (e.g. a misaligned overview explanation); `expect` guards the target. */
  /** Short-page explanations keyed by their finding's title (the finding's ID); unpaired findings get none. */
  | { kind: 'pair_explanations'; pairs: { title: string; text: string }[] }
  | { kind: 'remove_item'; path: '@overview_findings' | '@finding_connectors'; index: number; expect: string }
  /** A source removed; its markers go and later markers are renumbered everywhere. */
  | { kind: 'remove_source'; index: number }
  /** A whole finding hidden, with its overview explanation. */
  | { kind: 'hide_finding'; index: number }
  | { kind: 'source'; index: number; set: Partial<ReportRow['synthesized_output']['sources'][number]> }
  /** `key`: text anywhere in the plan can cite it as [@key]; a source already listed (same link) is reused. */
  | { kind: 'add_source'; source: ReportRow['synthesized_output']['sources'][number]; key?: string }
  /**
   * A titled section with its own text, citing sources by [n] or [@key]. As a section it shows where `place`
   * says (both views); as a finding it is inserted among the findings at `index`, with `short` as its
   * short-view explanation. Refused when its text cites no source.
   */
  | { kind: 'add_section'; id: string; title: string; text: string; as?: 'section'; place: AddedSection['place'] }
  | { kind: 'add_section'; id: string; title: string; text: string; as: 'finding'; index: number; short?: string; hook?: string };

/** `keepEmpty`: leave emptied list items in place (for applying edits one at a time without shifting indexes). */
export function applyEdits(r: ReportRow, edits: Edit[], { keepEmpty = false } = {}): ReportRow {
  let c = structuredClone(r);
  const o = () => c.synthesized_output;
  const goneFindings = new Set<number>();
  // Source keys live on the shown copy, so edits applied one call at a time (keepEmpty) still find them.
  const keys = new Map<string, number>(Object.entries(c.source_keys ?? {}));
  // Every string an edit brings is resolved and checked when the edit is applied: [@key] and lists become
  // single [n] markers; anything key-like left over is refused, so it can never reach a reader.
  const rk = (t: string) => resolveCitations(t, keys);
  for (const e of edits) {
    if (e.kind === 'culture') {
      const text = rk(e.text);
      let entries = Object.entries(o().how_cultures_describe).map(([k, v]) => (k === e.from ? [e.to ?? k, text] as [string, string] : [k, v] as [string, string]));
      if (e.first) entries = [...entries.filter(([k]) => k === (e.to ?? e.from)), ...entries.filter(([k]) => k !== (e.to ?? e.from))];
      o().how_cultures_describe = Object.fromEntries(entries);
      if (e.to && e.to !== e.from) {
        const to = e.to;
        o().traditions_analyzed = (o().traditions_analyzed ?? []).map((t) => (t === e.from ? to : t));
        o().shared_elements_matrix = (o().shared_elements_matrix ?? []).map((m) => ({ ...m, traditions: Object.fromEntries(Object.entries(m.traditions ?? {}).map(([t, v]) => [t === e.from ? to : t, v])) }));
      }
    } else if (e.kind === 'source') {
      if (o().sources[e.index]) o().sources[e.index] = { ...o().sources[e.index], ...e.set };
    } else if (e.kind === 'add_source') {
      const same = e.source.url ? o().sources.findIndex((x) => x.url && x.url === e.source.url) : -1;
      if (same < 0) o().sources = [...o().sources, e.source];
      const n = (same < 0 ? o().sources.length - 1 : same) + 1;
      if (e.key) {
        if (keys.has(e.key) && keys.get(e.key) !== n) throw new Error(`add_source: key "${e.key}" already names another source`);
        keys.set(e.key, n);
      }
    } else if (e.kind === 'add_section') {
      if ((c.added_sections ?? []).some((x) => x.id === e.id) || (c.added_finding_ids ?? []).includes(e.id)) throw new Error(`add_section: a section "${e.id}" is already added`);
      const text = rk(e.text);
      if (citations(text).length === 0) throw new Error(`add_section: "${e.title.slice(0, 60)}" cites no source`);
      if (e.as === 'finding') {
        // Positions shift when a finding is inserted: a hidden-finding edit listed earlier would then point at the wrong one.
        if (goneFindings.size) throw new Error('add_section: add findings before any hide_finding edit');
        insertFinding(c, e.index, { title: rk(e.title), content: text, evidence_hook: e.hook ? rk(e.hook) : '' }, e.short ? rk(e.short) : null);
        c.added_finding_ids = [...(c.added_finding_ids ?? []), e.id];
      } else {
        c.added_sections = [...(c.added_sections ?? []), { id: e.id, title: rk(e.title), text, place: e.place }];
      }
    } else if (e.kind === 'text') {
      const cur = textAt(c, e.path);
      const from = rk(e.from);
      if (cur == null || !cur.includes(from)) throw new Error(`text edit target not found in ${e.path}: "${from.slice(0, 80)}"`);
      setTextAt(c, e.path, cur.replace(from, rk(e.to)).replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim());
    } else if (e.kind === 'set') {
      const cur = textAt(c, e.path);
      if (cur != null && cur.trim()) throw new Error(`set: ${e.path} is not empty; use a text edit`);
      setTextAt(c, e.path, rk(e.to).trim());
    } else if (e.kind === 'pair_explanations') {
      const layers = o().jaw_drop_layers;
      for (const p of e.pairs) if (!layers.some((l) => l.title === p.title)) throw new Error(`pair_explanations: no finding titled "${p.title.slice(0, 60)}"`);
      c.overview_findings = layers.map((l) => { const t = e.pairs.find((p) => p.title === l.title)?.text; return t == null ? null : rk(t); }) as never;
    } else if (e.kind === 'remove_item') {
      const key = e.path.slice(1) as 'overview_findings' | 'finding_connectors';
      const list = c[key] as string[] | null | undefined;
      if (!list || !(list[e.index] ?? '').startsWith(e.expect)) throw new Error(`remove_item: ${e.path}.${e.index} does not start with "${e.expect.slice(0, 40)}"`);
      c[key] = list.filter((_, i) => i !== e.index) as never;
    } else if (e.kind === 'remove_source') {
      const n = e.index + 1;
      o().sources = o().sources.filter((_, i) => i !== e.index);
      c = renumber(c, n);
      // Keys follow their sources: the removed one is forgotten, later ones move down by one.
      for (const [k, v] of [...keys]) { if (v === n) keys.delete(k); else if (v > n) keys.set(k, v - 1); }
    } else if (e.kind === 'hide_finding') {
      goneFindings.add(e.index);
    }
  }
  if (keys.size) c.source_keys = Object.fromEntries(keys);
  if (goneFindings.size) {
    // Permanent check (24 Dec): the overview's linking lines into and out of a removed
    // finding go too. Connector n sits after the n-th overview finding.
    const top = o().jaw_drop_layers.map((l, i) => ({ l, i })).filter(({ l }) => !isMetaToolFinding(l)).slice(0, overviewFindingCount(c)).map(({ i }) => i);
    if (c.finding_connectors) {
      const conn = [...c.finding_connectors];
      for (const gi of goneFindings) {
        const p = top.indexOf(gi);
        if (p < 0) continue;
        if (p > 0 && conn[p - 1] != null) conn[p - 1] = '';
        if (conn[p] != null) conn[p] = '';
      }
      c.finding_connectors = conn;
    }
    o().jaw_drop_layers = o().jaw_drop_layers.filter((_, i) => !goneFindings.has(i));
    if (c.overview_findings) c.overview_findings = c.overview_findings.filter((_, i) => !goneFindings.has(i));
  }
  if (keepEmpty) return c;
  // Emptied list items are dropped.
  o().open_questions = (o().open_questions ?? []).filter((q) => q.trim());
  o().key_findings = (o().key_findings ?? []).filter((k) => k?.finding?.trim());
  const wis = o().where_it_stands;
  if (wis) for (const k of ['agreed', 'disputed', 'unresolved', 'would_settle'] as const) if (wis[k]) wis[k] = wis[k]!.filter((t) => t.trim());
  return c;
}

/**
 * Citation markers in plan text: [@key] becomes the number of the source added under that key, and a list with
 * a key ([@a, @b], [@a, 2]) becomes separate markers ([n][m]). Number-only markers ([4], [4, 5]) are left exactly
 * as written (R53 regression: live plans match text containing [2, 3]). An unknown key is
 * refused; anything still looking like a key afterwards is refused too, so it can never reach a reader.
 */
export function resolveCitations(t: string, keys: Map<string, number>): string {
  const out = t.replace(/\[\s*((?:@[A-Za-z0-9_-]+|\d+)(?:\s*,\s*(?:@[A-Za-z0-9_-]+|\d+))*)\s*\]/g, (whole, list: string) => {
    const items = list.split(/\s*,\s*/);
    // Number-only markers stay exactly as written: existing text and plans use [2, 3], and a find-and-replace must still match.
    if (!items.some((it) => it.startsWith('@'))) return whole;
    return items.map((it) => {
      if (!it.startsWith('@')) return `[${it}]`;
      const n = keys.get(it.slice(1));
      if (n == null) throw new Error(`unknown source key "${it.slice(1)}"`);
      return `[${n}]`;
    }).join('');
  });
  if (/\[\s*@/.test(out)) throw new Error(`unresolved source key in: "${out.slice(0, 80)}"`);
  return out;
}

/**
 * Inserts a finding at `at`, keeping everything counted by position in step: its short-view explanation goes
 * in at the same place, levels are renumbered (no two findings share one), and the short-view connectors on
 * either side of the new finding are blanked so no linking line points at the wrong finding.
 */
function insertFinding(c: ReportRow, at0: number, layer: { title: string; content: string; evidence_hook: string }, short: string | null): void {
  const layers = c.synthesized_output.jaw_drop_layers;
  const at = Math.max(0, Math.min(at0, layers.length));
  const shownBefore = layers.slice(0, at).filter((l) => !isMetaToolFinding(l)).length;
  layers.splice(at, 0, { level: at + 1, ...layer } as (typeof layers)[number]);
  layers.forEach((l, i) => { (l as { level: number }).level = i + 1; });
  if (c.overview_findings) { const ov = [...c.overview_findings]; while (ov.length < at) ov.push(null as never); ov.splice(at, 0, short as never); c.overview_findings = ov; }
  else if (short) c.overview_findings = layers.map((_, i) => (i === at ? short : null)) as never;
  if (c.finding_connectors && shownBefore < 4) {
    const conn = [...c.finding_connectors];
    if (shownBefore > 0 && shownBefore - 1 < conn.length) conn[shownBefore - 1] = '';
    if (shownBefore <= conn.length) conn.splice(shownBefore, 0, '');
    c.finding_connectors = conn;
  }
}

/**
 * Citation numbers that point to no listed source are left out of everything a reader sees (R57): with numbers
 * shown to every reader, a link must always lead to a source. The stored report is untouched; the numbers
 * dropped are returned so they can be listed for repair. A report with none comes back as the same object.
 */
export function dropDanglingCitations(r: ReportRow): { report: ReportRow; dropped: number[] } {
  const n = r.synthesized_output.sources?.length ?? 0;
  const dropped = new Set<number>();
  const fix = (t: string) => t.replace(/(\s*)\[(\d+(?:\s*,\s*\d+)*)\]/g, (whole, ws: string, list: string) => {
    const nums = list.split(/\s*,\s*/).map(Number);
    const keep = nums.filter((x) => x >= 1 && x <= n);
    if (keep.length === nums.length) return whole;
    nums.filter((x) => !keep.includes(x)).forEach((x) => dropped.add(x));
    return keep.length ? `${ws}[${keep.join(', ')}]` : '';
  });
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') return key === 'url' ? v : fix(v);
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'sources' ? x : walk(x, k)]));
    return v;
  };
  const out = walk(r) as ReportRow;
  return dropped.size ? { report: out, dropped: [...dropped].sort((a, b) => a - b) } : { report: r, dropped: [] };
}

/** Drops citation [n] and shifts every later number down by one, in every string. */
function renumber(r: ReportRow, n: number): ReportRow {
  const fix = (t: string) => t.replace(/(\s*)\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g, (_, ws: string, list: string) => {
    const nums = list.split(/\s*,\s*/).flatMap((p) => { const [a, b] = p.split(/\s*[–-]\s*/).map(Number); return b ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a]; })
      .filter((x) => x !== n).map((x) => (x > n ? x - 1 : x));
    return nums.length ? ws + nums.map((x) => `[${x}]`).join('') : '';
  }).replace(/(\[\d+\])(?=\1)/g, '');
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') return key === 'url' ? v : fix(v);
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'sources' ? x : walk(x, k)]));
    return v;
  };
  return walk(r) as ReportRow;
}

/** List items a reader can see: an item emptied by an edit or a hide draws no empty box (Mike, 27 Dec). */
export function shownItems<T>(items: T[] | null | undefined, text: (x: T) => string | null | undefined = (x) => x as unknown as string): T[] {
  return (items ?? []).filter((x) => !!text(x)?.trim());
}
