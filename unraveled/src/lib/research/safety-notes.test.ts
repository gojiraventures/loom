import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { SAFETY_NOTES, safetyNoteFor } from './safety-notes';

describe('per-report safety notes', () => {
  it('the psychedelics report has its own note; others keep the generic box', () => {
    expect(safetyNoteFor('psychedelic-medicine-shaman-pharmacology-history')).not.toBeNull();
    // R29: pineal gland, Darwin's wasp and tree of life now have their own notes, built from the reviewed safety list
    expect(safetyNoteFor('the-seat-of-the-soul-revisited-pineal-gland-dmt-and-the-neuroscience-of-mystical-vision')).not.toBeNull();
    expect(safetyNoteFor('heliotherapy-nobel-prize-reversal-analysis')).toBeNull();
  });
  it('every note keeps the warnings and the not-reviewed line', () => {
    for (const n of Object.values(SAFETY_NOTES)) {
      const full = n.sections.map((s) => `${s.lead} ${s.text}`).join(' ');
      expect(full).toMatch(/not been reviewed by a medical professional/);
      expect(full).toMatch(/emergency services/);
      expect(n.summary).toMatch(/doctor/);
      expect(n.sources.length).toBeGreaterThan(0);
    }
  });
  it('no reassuring line from a dated source: the clinical-study death line is gone (reviewer, R14)', () => {
    const n = safetyNoteFor('psychedelic-medicine-shaman-pharmacology-history')!;
    const full = n.sections.map((s) => s.text).join(' ');
    expect(full).not.toMatch(/no death has been seen/i);
    expect(full).toMatch(/clinician monitors the person in a controlled setting/);
  });
  it('the ayahuasca note keeps the antidepressant warning visible without opening anything', () => {
    expect(safetyNoteFor('psychedelic-medicine-shaman-pharmacology-history')!.summary).toMatch(/antidepressants/);
  });
  it('R29: the new notes use the reviewed lines word for word, and Mike\'s released ayahuasca wording stays', () => {
    const list = JSON.parse(readFileSync('src/lib/research/safety-list.json', 'utf8')) as { entries: { id: string; subject: string; note: { text: string }[] }[] };
    const ids: Record<string, string[]> = {
      'the-seat-of-the-soul-revisited-pineal-gland-dmt-and-the-neuroscience-of-mystical-vision': ['ayahuasca', 'dmt', '5-meo-dmt'],
      'natures-exit-protocol-darwins-wasp-predation-neurochemistry-the-mercy-problem': ['ayahuasca', 'psilocybin-lsd', 'dmt', 'ketamine'],
      'the-axis-of-everything-why-every-culture-on-earth-invented-the-tree-of-life': ['ayahuasca', 'dmt'],
      'psychedelic-medicine-shaman-pharmacology-history': ['psilocybin-lsd', 'dmt', 'peyote-mescaline', 'mdma', 'ibogaine', 'kava', 'ergot'],
    };
    for (const [slug, want] of Object.entries(ids)) {
      const n = safetyNoteFor(slug)!; const full = n.sections.map((s) => s.text).join(' ');
      for (const id of want) for (const line of list.entries.find((e) => e.id === id)!.note) expect(full).toContain(line.text);
    }
    expect(safetyNoteFor('psychedelic-medicine-shaman-pharmacology-history')!.summary.startsWith('We aren’t doctors, and this isn’t advice to try anything. Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first.')).toBe(true);
  });
  it('the page uses the per-report note when there is one, and the generic box otherwise', () => {
    const page = readFileSync('src/app/topics/[slug]/page.tsx', 'utf8');
    expect(page).toMatch(/safetyNoteFor\(slug\)/);
    expect(page).toMatch(/HEALTH_DISCLAIMER/);
  });
  it('the full note opens in place with a native details element, not a pop-up', () => {
    const c = readFileSync('src/components/topic/SafetyNote.tsx', 'utf8');
    expect(c).toMatch(/<details/);
    expect(c).toMatch(/<summary/);
    expect(c).not.toMatch(/'use client'|onClick|dialog/);
  });
});
