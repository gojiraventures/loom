import { describe, expect, it } from 'vitest';
import { MUSE_SPEC_MARKDOWN, MUSE_SPEC_VERSION, museOpenApi } from './spec';

describe('Muse spec stays in sync with the endpoints', () => {
  it('is version muse-v2', () => {
    expect(MUSE_SPEC_VERSION).toBe('muse-v2');
  });

  it('advertises every live endpoint in the OpenAPI paths', () => {
    const paths = Object.keys((museOpenApi().paths ?? {}) as Record<string, unknown>);
    for (const p of ['/health', '/ideas', '/generate', '/content', '/visual-brief', '/motion-brief', '/visual-qa', '/posted', '/spec']) {
      expect(paths).toContain(p);
    }
  });

  it('documents the new endpoints and anti-fabrication rules in the markdown', () => {
    for (const token of ['/visual-brief', '/posted', 'type_only', 'asset_hash', 'repetition_report', 'Retry-After']) {
      expect(MUSE_SPEC_MARKDOWN).toContain(token);
    }
  });

  it('keeps /spec public (no bearer) but gates everything else', () => {
    const paths = museOpenApi().paths as Record<string, Record<string, { security?: unknown[] }>>;
    expect(paths['/spec'].get.security).toEqual([]);
    expect(paths['/posted'].post.security).not.toEqual([]);
    expect(paths['/visual-qa'].post.security).not.toEqual([]);
  });
});
