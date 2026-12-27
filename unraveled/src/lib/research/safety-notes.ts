/**
 * Per-report safety notes (Mike, 27 Dec). A report listed here shows its own checked note in place of the
 * generic health box: a short line that is always visible, and the full note, which opens in place.
 * Every factual line was checked against the sources listed with it. Reports not listed keep the generic box
 * until they have their own checked wording, so the ayahuasca wording never appears where it does not fit.
 */
export type SafetyNote = {
  summary: string;
  sections: { lead: string; text: string }[];
  sources: { cite: string; url: string }[];
};

export const SAFETY_NOTES: Record<string, SafetyNote> = {
  'psychedelic-medicine-shaman-pharmacology-history': {
    summary:
      'We aren’t doctors, and this isn’t advice to try anything. Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first.',
    sections: [
      {
        lead: 'Before you go further.',
        text: 'We aren’t doctors. This report covers history and research. It isn’t medical advice, and it isn’t a suggestion to try anything. It has not been reviewed by a medical professional.',
      },
      {
        lead: 'Some of these substances can seriously hurt you.',
        text: 'Ayahuasca can interact with common antidepressants and some other medicines and cause serotonin syndrome, which can be life-threatening. The reason is understood: chemicals in the ayahuasca vine block an enzyme called MAO, and that is what makes mixing it with antidepressants dangerous. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. Psychedelics can also raise heart rate and blood pressure, and can trigger psychosis in people at risk.',
      },
      {
        lead: 'Talk to your doctor or pharmacist first.',
        text: 'This matters most if you take any medication, are pregnant, have heart problems or seizures, or if you or a close relative has had psychosis, schizophrenia or bipolar disorder. Don’t stop a prescribed medicine on your own.',
      },
      {
        lead: 'Know the law where you live.',
        text: 'In the United States, psilocybin and DMT, the main active drug in ayahuasca, are illegal under federal law. The US Supreme Court has upheld one church’s right to drink ayahuasca in its rituals, and some states have relaxed their own rules on psilocybin.',
      },
      {
        lead: 'Good reviews aren’t proof of safety.',
        text: 'An experienced guide can’t make this risk-free. No death has been seen in a clinical study, where people are monitored by clinicians in a controlled setting.',
      },
      {
        lead: 'If someone becomes seriously unwell,',
        text: 'call emergency services right away.',
      },
    ],
    sources: [
      { cite: 'Callaway and Grob, “Ayahuasca preparations and serotonin reuptake inhibitors: a potential combination for severe adverse interactions”, Journal of Psychoactive Drugs (1998)', url: 'https://doi.org/10.1080/02791072.1998.10399712' },
      { cite: 'Malcolm and Lee, “Ayahuasca: An ancient sacrament for treatment of contemporary psychiatric illness?”, Mental Health Clinician (2017)', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6007657/' },
      { cite: 'UCSF Translational Psychedelic Research Program, “Medical Contraindications to ‘Classic’ Psychedelic Use” (2022)', url: 'https://psychedelics.ucsf.edu/blog/medical-contraindications-to-classic-psychedelic-use' },
      { cite: 'National Center for Complementary and Integrative Health (NIH), “Psilocybin for Mental Health and Addiction: What You Need To Know”', url: 'https://www.nccih.nih.gov/health/psilocybin-for-mental-health-and-addiction-what-you-need-to-know' },
    ],
  },
};

export function safetyNoteFor(slug: string): SafetyNote | null {
  return SAFETY_NOTES[slug] ?? null;
}
