/**
 * R130 1: the checker reads more. When a page can't be read and has no readable archive copy:
 * - a browser on the Mac reads pages built by script; a bot check is still a closed door;
 * - a DOI source gets its Crossref and OpenAlex record and abstract (they count only where a quote is found in them);
 * - a sentence read in full by a named reader (a reading record, only if Mike allows them) is not a sign-off.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cachedFetcher, fetchSourceText } from './source-text';
import { doiRecord, readings, applyReadings } from './more-reading';

const LONG = 'The 1700 Cascadia earthquake. '.repeat(40);
/** A web that returns a short shell for the page and no archive copy. */
function stubWeb(page: { status: number; body: string; type?: string }) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (url: string) => {
    calls.push(url);
    if (url.includes('archive.org/wayback')) return new Response(JSON.stringify({ archived_snapshots: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
    return new Response(page.body, { status: page.status, headers: { 'content-type': page.type ?? 'text/html' } });
  });
  return calls;
}
afterEach(() => vi.unstubAllGlobals());

describe('a browser for pages built by script (R130 1)', () => {
  it('an empty shell is read with the browser', async () => {
    stubWeb({ status: 200, body: '<html><body><div id="app"></div></body></html>' });
    const s = await fetchSourceText('https://earthquake.usgs.gov/x', { browser: async () => ({ title: 'USGS', text: LONG }) });
    expect(s).toMatchObject({ via: 'browser', text: expect.stringContaining('Cascadia') });
  });
  it('a bot check in the browser is still a closed door', async () => {
    stubWeb({ status: 200, body: '<html><body></body></html>' });
    const s = await fetchSourceText('https://example.org/x', { browser: async () => ({ title: 'Just a moment...', text: 'Verify you are human. Checking your browser before accessing.' }) });
    expect(s.text).toBeNull();
    expect(s.why_unreadable).toMatch(/bot check/);
  });
  it('a site that refuses us (403) is not opened with the browser', async () => {
    stubWeb({ status: 403, body: 'Forbidden' });
    let used = false;
    const s = await fetchSourceText('https://example.org/x', { browser: async () => { used = true; return { title: 't', text: LONG }; } });
    expect(used).toBe(false);
    expect(s.text).toBeNull();
  });
  it('with no browser given, nothing changes', async () => {
    stubWeb({ status: 200, body: '<html><body></body></html>' });
    expect((await fetchSourceText('https://example.org/x')).text).toBeNull();
  });
});

describe('the Crossref and OpenAlex record of a DOI source (R130 1)', () => {
  it('a DOI page that refuses us is read from its record and abstract', async () => {
    stubWeb({ status: 403, body: 'Forbidden' });
    const s = await fetchSourceText('https://doi.org/10.1126/science.aal1369', { record: async (doi) => (doi === '10.1126/science.aal1369' ? 'Record: Comment on "Outburst flood at 1920 BCE…", Science, a comment.' : null) });
    expect(s).toMatchObject({ via: 'record', text: expect.stringContaining('Comment on') });
  });
  it('a page that is not a DOI never asks for a record', async () => {
    stubWeb({ status: 403, body: 'Forbidden' });
    let asked = false;
    await fetchSourceText('https://example.org/x', { record: async () => { asked = true; return 'x'; } });
    expect(asked).toBe(false);
  });
  it('the record is made from Crossref\'s title, journal, type and abstract, and OpenAlex\'s abstract', async () => {
    const fetchJSON = async (url: string) => (url.includes('crossref')
      ? { message: { title: ['Comment on "Outburst flood"'], 'container-title': ['Science'], type: 'journal-article', abstract: '<jats:p>Wu et al. date the flood to 1920 BCE.</jats:p>' } }
      : { abstract_inverted_index: { The: [0], bay: [1], dried: [2], out: [3] } });
    const t = await doiRecord('10.1126/science.aal1369', fetchJSON);
    expect(t).toContain('Title: Comment on "Outburst flood"');
    expect(t).toContain('Journal: Science');
    expect(t).toContain('Abstract (Crossref): Wu et al. date the flood to 1920 BCE.');
    expect(t).toContain('Abstract (OpenAlex): The bay dried out');
  });
  it('no record anywhere: nothing', async () => {
    expect(await doiRecord('10.1/x', async () => null)).toBeNull();
  });
});

describe('a cached unreadable source is tried once more with the new readers', () => {
  it('a cached "unreadable" result is fetched again when a browser or record reader is given', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cache-'));
    stubWeb({ status: 200, body: '<html><body></body></html>' });
    const plain = cachedFetcher(dir);
    expect((await plain('https://earthquake.usgs.gov/x')).text).toBeNull();
    const more = cachedFetcher(dir, 72, { browser: async () => ({ title: 'USGS', text: LONG }) });
    expect((await more('https://earthquake.usgs.gov/x')).via).toBe('browser');
  });
});

describe('reading records (R130 1; only if Mike allows them)', () => {
  const rec = { url: 'https://www.jstor.org/stable/4199766', sentence: 'He judged the last and largest flood at Kish too late for the story.', read_by: 'the reviewer', read_at: '2026-12-29', pages: '69–70', read: 'all' as const, supports: true };
  it('a sentence read in full by a named reader is not a sign-off; it is noted with who, when and where', () => {
    const r = applyReadings([{ key: 'k', claim: rec.sentence, url: rec.url, source: 'Mallowan', passage: null }, { key: 'k2', claim: 'Another sentence entirely here.', url: rec.url, source: 'Mallowan', passage: null }], [rec]);
    expect(r.left.map((s) => s.key)).toEqual(['k2']);
    expect(r.noted[0]).toMatchObject({ why: expect.stringMatching(/read in full by the reviewer on 2026-12-29, pages 69–70/) });
  });
  it('a record counts only for the exact sentence: any change ends it; "does not support" never counts', () => {
    expect(applyReadings([{ key: 'k', claim: 'He judged the last flood at Kish too late.', url: rec.url, source: 'M', passage: null }], [rec]).left).toHaveLength(1);
    expect(applyReadings([{ key: 'k', claim: rec.sentence, url: rec.url, source: 'M', passage: null }], [{ ...rec, supports: false }]).left).toHaveLength(1);
  });
  it('a sign-off that also carries a note (close to a removed claim) stays for Mike', () => {
    expect(applyReadings([{ key: 'k', claim: rec.sentence, url: rec.url, source: 'M', passage: null, note: 'close to a removed claim' }], [rec]).left).toHaveLength(1);
  });
  it('R131 3: the record says whether the reader read all of the source or only the passage', () => {
    const r = applyReadings([{ key: 'k', claim: rec.sentence, url: rec.url, source: 'M', passage: null }], [{ ...rec, read: 'passage' }]);
    expect(r.noted[0].why).toMatch(/read the passage \(pages 69–70\) by the reviewer on 2026-12-29/);
  });
  it('a record that does not say how much was read does not count', () => {
    const f = join(mkdtempSync(join(tmpdir(), 'r-')), 'source-reads.json');
    writeFileSync(f, JSON.stringify([{ ...rec, read: undefined }]));
    expect(readings(f)).toEqual([]);
  });
  it('no file, no records', () => {
    expect(readings('/nonexistent/source-reads.json')).toEqual([]);
    const f = join(mkdtempSync(join(tmpdir(), 'r-')), 'source-reads.json');
    writeFileSync(f, JSON.stringify([rec]));
    expect(readings(f)).toHaveLength(1);
  });
});
