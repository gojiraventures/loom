import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// validateImage / quickRejectCheck are dynamically imported inside the loop; mock them.
const validateImage = vi.fn();
const quickRejectCheck = vi.fn();
vi.mock('@/lib/media/image-validator', () => ({ validateImage, quickRejectCheck }));

import { generateWithValidation } from './comfyui';

function fakeGen(label: string) {
  return vi.fn(async () => ({ buffer: Buffer.from(label), filename: `${label}.png` }));
}

describe('generateWithValidation — approved flag is honest', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    quickRejectCheck.mockResolvedValue({ reject: false });
    validateImage.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it('returns approved:true on the first validated image', async () => {
    validateImage.mockResolvedValue({ approved: true, identified_subject: 'x', issues: [], prompt_additions: '', summary: 'ok' });
    const res = await generateWithValidation('p', 'intent', 64, 64, 3, fakeGen('a'));
    expect(res.approved).toBe(true);
    expect(res.attempts).toBe(1);
  });

  it('returns approved:FALSE when no attempt passes by maxAttempts (does not pass off the last failure)', async () => {
    validateImage.mockResolvedValue({ approved: false, identified_subject: 'wrong', issues: ['bad'], prompt_additions: 'fix it', summary: 'mismatch' });
    const res = await generateWithValidation('p', 'intent', 64, 64, 3, fakeGen('b'));
    expect(res.approved).toBe(false); // the safety contract: a returned failed image is flagged
    expect(res.attempts).toBe(3);
    expect(res.history).toHaveLength(3);
  });

  it('returns approved:FALSE when the final attempt fails the cheap pixel check', async () => {
    quickRejectCheck.mockResolvedValue({ reject: true, reason: 'black frame' });
    const res = await generateWithValidation('p', 'intent', 64, 64, 2, fakeGen('c'));
    expect(res.approved).toBe(false);
    expect(validateImage).not.toHaveBeenCalled(); // pixel reject skips the Gemini call
  });
});
