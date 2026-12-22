import { expect, it } from 'vitest';
import { parseMotionBrief } from './motion-brief';

it('parses a valid motion brief', () => {
  const brief = parseMotionBrief(JSON.stringify({
    format: 'reel', aspect_ratio: '9:16', duration_seconds: 12,
    scenes: [{ index: 0, duration_seconds: 4, on_screen_text: 'A quiet claim', visual: 'source image push-in', motion: 'slow zoom' }],
    audio: 'low ambient drone', source_asset_ref: 'https://x/y.png', notes: '',
  }));
  expect(brief?.format).toBe('reel');
  expect(brief?.scenes).toHaveLength(1);
});

it('strips code fences', () => {
  const brief = parseMotionBrief('```json\n{"format":"short","aspect_ratio":"9:16","duration_seconds":10,"scenes":[],"audio":"","source_asset_ref":null,"notes":""}\n```');
  expect(brief?.format).toBe('short');
});

it('returns null on garbage or missing scenes', () => {
  expect(parseMotionBrief('not json')).toBeNull();
  expect(parseMotionBrief('{"format":"reel"}')).toBeNull(); // no scenes array
});
