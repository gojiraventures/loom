/**
 * Per-report safety notes (Mike, 27 Dec). A report listed here shows its own checked note in place of the
 * generic health box: a short line that is always visible, and the full note, which opens in place.
 * Every factual line was checked against the sources listed with it. Reports not listed keep the generic box
 * until they have their own checked wording, so the ayahuasca wording never appears where it does not fit.
 * R29 (prepared, not live until Mike says so): notes for the pineal gland, Darwin's wasp and tree of life reports, and
 * more subjects on Psychedelic Medicine, built word for word from the reviewed safety list (engine dangers.json).
 */
export type SafetyNote = {
  summary: string;
  sections: { lead: string; text: string }[];
  sources: { cite: string; url: string }[];
};

export const SAFETY_NOTES: Record<string, SafetyNote> = {
  'psychedelic-medicine-shaman-pharmacology-history': {
    summary:
      "We aren’t doctors, and this isn’t advice to try anything. Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. Psilocybin and LSD can raise blood pressure and heart rate, and they are not safe for people with psychotic conditions like schizophrenia or severe bipolar disorder. Some poisonous mushrooms look like psilocybin mushrooms, and mistaking them can be fatal. Psilocybin and LSD, DMT, Peyote and mescaline: They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Peyote’s mescaline is a classic psychedelic: these drugs raise blood pressure and heart rate, and they are not safe for people who are pregnant, have seizures or serious heart disease, or have a personal or family history of schizophrenia or bipolar disorder. MDMA can cause a dangerously steep rise in body temperature, especially in a warm place or with heavy activity, and it may raise blood pressure. Ibogaine can seriously disturb the heart’s rhythm, in both supervised and unsupervised use, and deaths have been reported after taking it. Kava products have been linked to rare cases of liver injury, some serious or even fatal, and kava may carry special risks in pregnancy or while breastfeeding. Ergot is a fungus that infects rye, wheat and barley. In past centuries, bread made from ergot-infected flour caused mass poisonings: one form brought gangrene that cost people their limbs or their lives, another brought muscle spasms and convulsions. Some medicines made from ergot must not be taken with certain antibiotics, antifungal drugs or HIV medicines, because together they can cause acute ergot poisoning. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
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
        text: 'An experienced guide can’t make this risk-free. In psychedelic-assisted therapy, a clinician monitors the person in a controlled setting.',
      },
      {
        lead: 'If someone becomes seriously unwell,',
        text: 'call emergency services right away.',
      },
      {
        lead: "Psilocybin and LSD.",
        text: "Psilocybin and LSD can raise blood pressure and heart rate, and they are not safe for people with psychotic conditions like schizophrenia or severe bipolar disorder. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. People taking lithium may face a serious seizure risk, based on user reports. Some poisonous mushrooms look like psilocybin mushrooms, and mistaking them can be fatal. Illegally made drugs may be contaminated with fentanyl or other dangerous substances.",
      },
      {
        lead: "DMT.",
        text: "DMT is a classic psychedelic: these drugs raise blood pressure and heart rate. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
      },
      {
        lead: "Peyote and mescaline.",
        text: "Peyote’s mescaline is a classic psychedelic: these drugs raise blood pressure and heart rate, and they are not safe for people who are pregnant, have seizures or serious heart disease, or have a personal or family history of schizophrenia or bipolar disorder. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
      },
      {
        lead: "MDMA.",
        text: "MDMA can cause a dangerously steep rise in body temperature, especially in a warm place or with heavy activity, and it may raise blood pressure. Using it with alcohol or SSRI antidepressants may increase the risk of harm. Do not stop a prescribed medicine on your own. Drugs sold as MDMA may contain other drugs, such as methamphetamine, and illegally made opioids like fentanyl are increasingly found in the drug supply.",
      },
      {
        lead: "Ibogaine.",
        text: "Ibogaine can seriously disturb the heart’s rhythm, in both supervised and unsupervised use, and deaths have been reported after taking it. People react very differently: dangerous heart rhythms have followed both modest and very high doses.",
      },
      {
        lead: "Kava.",
        text: "Kava products have been linked to rare cases of liver injury, some serious or even fatal, and kava may carry special risks in pregnancy or while breastfeeding. Do not use it with alcohol or other sedatives, such as benzodiazepines. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
      },
      {
        lead: "Ergot.",
        text: "Ergot is a fungus that infects rye, wheat and barley. In past centuries, bread made from ergot-infected flour caused mass poisonings: one form brought gangrene that cost people their limbs or their lives, another brought muscle spasms and convulsions. Some medicines made from ergot must not be taken with certain antibiotics, antifungal drugs or HIV medicines, because together they can cause acute ergot poisoning. Ask your doctor or pharmacist before combining any medicine with one made from ergot, and do not stop a prescribed medicine on your own.",
      },
    ],
    sources: [
      { cite: 'Callaway and Grob, “Ayahuasca preparations and serotonin reuptake inhibitors: a potential combination for severe adverse interactions”, Journal of Psychoactive Drugs (1998)', url: 'https://doi.org/10.1080/02791072.1998.10399712' },
      { cite: 'Malcolm and Lee, “Ayahuasca: An ancient sacrament for treatment of contemporary psychiatric illness?”, Mental Health Clinician (2017). Disclosure stated in the paper: Lee is a consultant for Otsuka America Pharmaceutical, Inc.', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6007657/' },
      { cite: 'UCSF Translational Psychedelic Research Program, “Medical Contraindications to ‘Classic’ Psychedelic Use” (2022)', url: 'https://psychedelics.ucsf.edu/blog/medical-contraindications-to-classic-psychedelic-use' },
      { cite: 'National Center for Complementary and Integrative Health (NIH), “Psilocybin for Mental Health and Addiction: What You Need To Know”', url: 'https://www.nccih.nih.gov/health/psilocybin-for-mental-health-and-addiction-what-you-need-to-know' },
      { cite: "NIDA (NIH), “Psychedelic and Dissociative Drugs”", url: "https://nida.nih.gov/research-topics/psychedelic-dissociative-drugs" },
      { cite: "Nayak et al., “Classic Psychedelic Coadministration with Lithium, but Not Lamotrigine, is Associated with Seizures: An Analysis of Online Psychedelic Experience Reports”, Pharmacopsychiatry (2021). Abstract only, via Europe PMC", url: "https://europepmc.org/article/MED/34348413" },
      { cite: "NIDA (NIH), “MDMA (Ecstasy/Molly)”", url: "https://nida.nih.gov/research-topics/mdma-ecstasy-molly" },
      { cite: "“Ibogaine: Therapeutic Potential, Cardiac Safety, and Translational Perspectives in the Treatment of Substance Use Disorders—A Scoping Review” (2026)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC12899015/" },
      { cite: "NCCIH (NIH), “Kava: Usefulness and Safety”", url: "https://www.nccih.nih.gov/health/kava" },
      { cite: "Smakosz et al., “The Usage of Ergot (Claviceps purpurea (fr.) Tul.) in Obstetrics and Gynecology: A Historical Perspective”, Toxins (2021)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8309974/" },
      { cite: "Schiff (2006), as above", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC1637017/" },
    ],
  },
  'the-seat-of-the-soul-revisited-pineal-gland-dmt-and-the-neuroscience-of-mystical-vision': {
    summary:
      "We aren’t doctors, and this isn’t advice to try anything. Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. DMT: They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. 5-MeO-DMT taken with an MAO inhibitor, including ayahuasca or Syrian rue seeds, often leads to a stronger, longer effect or more severe toxicity, and the combination may even be fatal. Deaths have been reported in people who combined them. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
    sections: [
      {
        lead: 'Before you go further.',
        text: 'We aren’t doctors. This report covers history and research. It isn’t medical advice, and it isn’t a suggestion to try anything. It has not been reviewed by a medical professional.',
      },
      {
        lead: "Ayahuasca.",
        text: "Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Ayahuasca can interact with common antidepressants and some other medicines and cause serotonin syndrome, which can be life-threatening. The reason is understood: chemicals in the ayahuasca vine block an enzyme called MAO, and that is what makes mixing it with antidepressants dangerous. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. Don’t stop a prescribed medicine on your own.",
      },
      {
        lead: "DMT.",
        text: "DMT is a classic psychedelic: these drugs raise blood pressure and heart rate. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
      },
      {
        lead: "5-MeO-DMT.",
        text: "5-MeO-DMT taken with an MAO inhibitor, including ayahuasca or Syrian rue seeds, often leads to a stronger, longer effect or more severe toxicity, and the combination may even be fatal. Deaths have been reported in people who combined them. Talk to your doctor first, and do not stop a prescribed medicine on your own.",
      },
      {
        lead: 'If someone becomes seriously unwell,',
        text: 'call emergency services right away.',
      },
    ],
    sources: [
      { cite: "Malcolm and Lee, “Ayahuasca: An ancient sacrament for treatment of contemporary psychiatric illness?”, Mental Health Clinician (2017). Disclosure stated in the paper: Lee is a consultant for Otsuka America Pharmaceutical, Inc.", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6007657/" },
      { cite: "UCSF Translational Psychedelic Research Program, “Medical Contraindications to ‘Classic’ Psychedelic Use” (2022)", url: "https://psychedelics.ucsf.edu/blog/medical-contraindications-to-classic-psychedelic-use" },
      { cite: "NIDA (NIH), as above", url: "https://nida.nih.gov/research-topics/psychedelic-dissociative-drugs" },
      { cite: "Shen et al., “Psychedelic 5-Methoxy-N,N-dimethyltryptamine: Metabolism, Pharmacokinetics, Drug Interactions, and Pharmacological Actions”, Current Drug Metabolism (2010)", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC3028383/" },
    ],
  },
  'natures-exit-protocol-darwins-wasp-predation-neurochemistry-the-mercy-problem': {
    summary:
      "We aren’t doctors, and this isn’t advice to try anything. Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. Psilocybin and LSD can raise blood pressure and heart rate, and they are not safe for people with psychotic conditions like schizophrenia or severe bipolar disorder. Some poisonous mushrooms look like psilocybin mushrooms, and mistaking them can be fatal. Psilocybin and LSD, DMT: They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Ketamine is an anaesthetic, and an overdose can cause unconsciousness and dangerously slowed breathing. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
    sections: [
      {
        lead: 'Before you go further.',
        text: 'We aren’t doctors. This report covers history and research. It isn’t medical advice, and it isn’t a suggestion to try anything. It has not been reviewed by a medical professional.',
      },
      {
        lead: "Ayahuasca.",
        text: "Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Ayahuasca can interact with common antidepressants and some other medicines and cause serotonin syndrome, which can be life-threatening. The reason is understood: chemicals in the ayahuasca vine block an enzyme called MAO, and that is what makes mixing it with antidepressants dangerous. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. Don’t stop a prescribed medicine on your own.",
      },
      {
        lead: "Psilocybin and LSD.",
        text: "Psilocybin and LSD can raise blood pressure and heart rate, and they are not safe for people with psychotic conditions like schizophrenia or severe bipolar disorder. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. People taking lithium may face a serious seizure risk, based on user reports. Some poisonous mushrooms look like psilocybin mushrooms, and mistaking them can be fatal. Illegally made drugs may be contaminated with fentanyl or other dangerous substances.",
      },
      {
        lead: "DMT.",
        text: "DMT is a classic psychedelic: these drugs raise blood pressure and heart rate. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
      },
      {
        lead: "Ketamine.",
        text: "Ketamine is an anaesthetic, and an overdose can cause unconsciousness and dangerously slowed breathing. It is also a prescribed medicine. If you have been prescribed it, follow your doctor’s advice. Do not stop a prescribed medicine on your own.",
      },
      {
        lead: 'If someone becomes seriously unwell,',
        text: 'call emergency services right away.',
      },
    ],
    sources: [
      { cite: "Malcolm and Lee, “Ayahuasca: An ancient sacrament for treatment of contemporary psychiatric illness?”, Mental Health Clinician (2017). Disclosure stated in the paper: Lee is a consultant for Otsuka America Pharmaceutical, Inc.", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6007657/" },
      { cite: "UCSF Translational Psychedelic Research Program, “Medical Contraindications to ‘Classic’ Psychedelic Use” (2022)", url: "https://psychedelics.ucsf.edu/blog/medical-contraindications-to-classic-psychedelic-use" },
      { cite: "NCCIH (NIH), “Psilocybin for Mental Health and Addiction: What You Need To Know”", url: "https://www.nccih.nih.gov/health/psilocybin-for-mental-health-and-addiction-what-you-need-to-know" },
      { cite: "NIDA (NIH), “Psychedelic and Dissociative Drugs”", url: "https://nida.nih.gov/research-topics/psychedelic-dissociative-drugs" },
      { cite: "Nayak et al., “Classic Psychedelic Coadministration with Lithium, but Not Lamotrigine, is Associated with Seizures: An Analysis of Online Psychedelic Experience Reports”, Pharmacopsychiatry (2021). Abstract only, via Europe PMC", url: "https://europepmc.org/article/MED/34348413" },
      { cite: "DEA, “Ketamine” drug fact sheet", url: "https://www.dea.gov/factsheets/ketamine" },
    ],
  },
  'the-axis-of-everything-why-every-culture-on-earth-invented-the-tree-of-life': {
    summary:
      "We aren’t doctors, and this isn’t advice to try anything. Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. DMT: They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
    sections: [
      {
        lead: 'Before you go further.',
        text: 'We aren’t doctors. This report covers history and research. It isn’t medical advice, and it isn’t a suggestion to try anything. It has not been reviewed by a medical professional.',
      },
      {
        lead: "Ayahuasca.",
        text: "Ayahuasca can be life-threatening if mixed with common antidepressants. Talk to your doctor first. Ayahuasca can interact with common antidepressants and some other medicines and cause serotonin syndrome, which can be life-threatening. The reason is understood: chemicals in the ayahuasca vine block an enzyme called MAO, and that is what makes mixing it with antidepressants dangerous. Deaths have been reported after ayahuasca ceremonies, but their circumstances are generally unclear; some may be linked to brews with extra, more toxic plants, or to people not being checked for drug interactions. Don’t stop a prescribed medicine on your own.",
      },
      {
        lead: "DMT.",
        text: "DMT is a classic psychedelic: these drugs raise blood pressure and heart rate. They should not be mixed with SSRI or MAOI antidepressants. Together they may cause serotonin syndrome, which is rare but can be life-threatening. Do not stop a prescribed medicine on your own. Talk to your doctor first.",
      },
      {
        lead: 'If someone becomes seriously unwell,',
        text: 'call emergency services right away.',
      },
    ],
    sources: [
      { cite: "Malcolm and Lee, “Ayahuasca: An ancient sacrament for treatment of contemporary psychiatric illness?”, Mental Health Clinician (2017). Disclosure stated in the paper: Lee is a consultant for Otsuka America Pharmaceutical, Inc.", url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6007657/" },
      { cite: "UCSF Translational Psychedelic Research Program, “Medical Contraindications to ‘Classic’ Psychedelic Use” (2022)", url: "https://psychedelics.ucsf.edu/blog/medical-contraindications-to-classic-psychedelic-use" },
      { cite: "NIDA (NIH), as above", url: "https://nida.nih.gov/research-topics/psychedelic-dissociative-drugs" },
    ],
  },
};

export function safetyNoteFor(slug: string): SafetyNote | null {
  return SAFETY_NOTES[slug] ?? null;
}
