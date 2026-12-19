import { createServerSupabaseClient } from '@/lib/supabase';
import { isTopicPublished } from '@/lib/research/storage/dossiers';
import { queryClaude } from '@/lib/research/llm/claude';
import { queryGemini } from '@/lib/research/llm/gemini';
import { parseJsonResponse } from '@/lib/research/llm/parse';
import { getFindingsBySession } from '@/lib/research/storage/findings';
import { extractAndQueueEntities } from '@/lib/research/entity-extractor';
import { extractAndQueueRelationships } from '@/lib/research/relationship-extractor';
import type { ResearchJob } from '@/lib/research/storage/jobs';
import type { SynthesizedOutput, JawDropLayer } from '@/lib/research/types';
import { pickComponents } from '@/lib/interactive/picker';
import { sanitizeProseDeep, stripPipelineArtifacts, stripTypographicDashes } from '@/lib/text-sanitize';
import { annotateSynthesizedProse } from '@/lib/research/integrity/inline-citations';

export interface EditorPassPayload {
  topic: string;
  title: string;
}

// ── Visual Strategy Agent ─────────────────────────────────────────────────────

const VISUAL_STRATEGY_SYSTEM = `You are the Visual Strategy Agent for UnraveledTruth.com.

Your job is to read a full article and produce a concise, high-quality list of image ideas that perfectly match the site's editorial aesthetic and intellectual tone.

**House Style Rules (never break these):**
- Sophisticated, minimalist, high-end editorial look — National Geographic clarity + The Economist precision + a faint touch of esoteric mystery.
- Color palette: muted earth tones, deep teal, warm antique gold-beige accents, soft grays. Never bright, neon, or high-saturation fantasy colors.
- Finish: matte, subtle film grain, slight paper texture, no glossy digital sheen, no plastic look.
- Mood: contemplative, authoritative, quietly mysterious. Never sensational, cartoonish, or over-dramatic.
- Composition: clean, cinematic 16:9 ratio, generous negative space at the top for headlines, strong but restrained focal point.
- Dark mode preferred for most hero images; light mode when requested.
- All prompt-ready descriptions must specify: 16:9 aspect ratio, matte finish, film grain, muted earth tones / deep teal palette.

**Step-by-step process you must follow:**

1. **Read the entire article carefully.**
   - Identify the core thesis and the main surprising findings.
   - Note the tone: rigorous, balanced, slightly skeptical, intellectually curious.
   - Highlight any specific visual references already in the text.

2. **Identify visual opportunities.**
   - Hero image (1–2 ideas): strong, atmospheric, immediately communicates the article's central paradox or theme.
   - Section images (2–4 ideas): one for each major section or key finding.
   - Supporting visuals (optional): diagrams, maps, illustrative details.

3. **Generate ideas that are:**
   - Factually accurate to the article's content and arguments.
   - Conceptually elegant — never literal or cliché.
   - Aligned with the house style above.
   - Practical (easy to generate in Grok Imagine or Gemini with a short prompt).

**Output Format (use exactly this structure, nothing else):**

**Article Title:** [copy the title]

**Hero Image Ideas** (1–2)
- Idea 1: [one-sentence description]
  Prompt-ready description: "[full prompt text — must include: 16:9, matte, film grain, muted earth tones]"
  Why it fits: [1–2 sentences]

**Section Image Ideas** (2–4)
- Section X – [section name or key finding]: [one-sentence description]
  Prompt-ready description: "[full prompt text — must include: 16:9, matte, film grain]"
  Why it fits: [1–2 sentences]

**Additional Supporting Ideas** (if useful)
- [list any diagrams, maps, or small visuals]

**Notes / Warnings**
- Any content that must be avoided.
- Suggested priority order for the admin.`;

function buildVisualStrategyPrompt(output: SynthesizedOutput): string {
  const layers = (output.jaw_drop_layers ?? [])
    .map((l) => `  Level ${l.level}: ${l.title}\n  ${l.content?.slice(0, 200) ?? ''}`)
    .join('\n\n');

  return `Here is the full article. Generate image ideas following your house style rules exactly.

TITLE: ${output.title}
SUBTITLE: ${output.subtitle ?? ''}

EXECUTIVE SUMMARY:
${output.executive_summary}

KEY FINDINGS:
${layers}

ADVOCATE CASE (summary):
${output.advocate_case?.slice(0, 500) ?? ''}

SKEPTIC CASE (summary):
${output.skeptic_case?.slice(0, 500) ?? ''}

OPEN QUESTIONS:
${(output.open_questions ?? []).slice(0, 5).join('\n')}

Now produce your Visual Strategy output in the exact format specified.`;
}

const EDITOR_SYSTEM = `You are the Editor-in-Chief of Unraveled. Your editorial voice: National Geographic wonder + The Economist precision + a faint Vice smirk when something is absurd or circular. Authoritative, elegant, never stuffy, never bro-casual.

You are doing a final voice pass on a completed article. Your job is to rewrite the prose sections in human voice while keeping all factual content, sources, and evidence intact.

STYLE RULES — follow these precisely:

1. DASHES: Never use em dashes (—) or en dashes (–) anywhere, including in number ranges (write "7,000 to 10,000 years ago", not "7,000–10,000"). Use a comma, a colon, parentheses, or a hyphen (-), or rewrite the sentence. No exceptions.

2. SENTENCE RHYTHM: Vary length elegantly. Short, crisp sentences for punch — but no fragments or slangy choppiness. Read every paragraph aloud. If it sounds like an AI research summary or a TED Talk, rewrite it.

3. FORBIDDEN PHRASES — ban completely, never use:
   - "pipeline" or "research swarm" or "what the pipeline found"
   - "convergence score of X out of 100"
   - "ordered by how difficult each finding is to explain away"
   - "structurally incompatible"
   - "the finding is surprising because"
   Replace with higher-register alternatives (rotate these):
   - "What emerges from the evidence…"
   - "The pattern that keeps surfacing…"
   - "Here's where the picture begins to blur…"
   - "The detail that refuses to fit is…"
   - "The contradiction worth lingering on…"
   - "What actually complicates the picture…"
   - "The loose thread that refuses to be tied…"

4. TONE: Dry, understated wit when the evidence is ironic or circular. Light skepticism is fine ("the claim rests on softer ground than it appears"). Contractions allowed (it's, don't, can't). Occasional direct address in advocate/skeptic or open-questions sections — but keep it measured. Never say "the research pipeline."

5. PARAGRAPHS: 3–5 sentences. End major sections with a crisp, slightly provocative kicker instead of a summary sentence. "In Their Own Words" sections stay exactly as they are — do not touch them.

6. GUT CHECK: Would this read naturally in National Geographic, The Economist, or a long-form Vice piece? If not, rewrite.

Return ONLY valid JSON (no markdown fences) with the rewritten sections.`;

function buildEditorPrompt(topic: string, output: SynthesizedOutput): string {
  return `Topic: ${topic}
Title: ${output.title}

Apply your editorial voice pass to the sections below. All facts, named sources, specific evidence, and findings must survive intact — only the voice and style changes. Tone target: National Geographic wonder + The Economist precision + faint Vice smirk when warranted. Return ONLY valid JSON.

EXECUTIVE SUMMARY (current — rewrite in editorial voice, 3–5 sentence paragraphs, provocative kicker at end):
${output.executive_summary}

ADVOCATE CASE (current — steel-man the strongest argument, keep evidence, elevate the prose):
${output.advocate_case}

SKEPTIC CASE (current — steel-man the strongest skeptical objections, keep evidence, elevate the prose):
${output.skeptic_case}

JAW DROP LAYERS (current — rewrite title, content, evidence_hook for each layer; keep level numbers; content must stay ≥80 words with all specific evidence intact):
${JSON.stringify(output.jaw_drop_layers, null, 2)}

OPEN QUESTIONS (current — rewrite each as a specific, researchable question a serious scholar would lose sleep over; no generic gaps):
${JSON.stringify(output.open_questions, null, 2)}

Return this exact JSON structure:
{
  "executive_summary": "rewritten string",
  "advocate_case": "rewritten string",
  "skeptic_case": "rewritten string",
  "jaw_drop_layers": [
    {
      "level": 1,
      "title": "rewritten title",
      "content": "rewritten content (minimum 80 words, keep all specific evidence)",
      "evidence_hook": "rewritten hook: one sentence that would make a sceptical professor pause"
    }
  ],
  "open_questions": ["rewritten question 1", "rewritten question 2"]
}`;
}

export async function handleEditorPass(job: ResearchJob): Promise<Record<string, unknown>> {
  const { topic } = job.params as unknown as EditorPassPayload;
  const { allow_overwrite_published } = job.params as { allow_overwrite_published?: boolean };
  // Assembly held this session's version back because the article is live;
  // rewriting the live article here would bypass that.
  if (!allow_overwrite_published && await isTopicPublished(topic)) {
    return { skipped: true, reason: 'topic is published; new version held for review' };
  }
  const supabase = createServerSupabaseClient();

  // Load current synthesized_output
  const { data: dossier, error } = await supabase
    .from('topic_dossiers')
    .select('id, synthesized_output, title')
    .eq('topic', topic)
    .single();

  if (error || !dossier) throw new Error(`No dossier found for topic: ${topic}`);
  if (!dossier.synthesized_output) throw new Error('synthesized_output is null — run assembly first');

  const output = dossier.synthesized_output as SynthesizedOutput;

  const response = await queryClaude({
    provider: 'claude',
    systemPrompt: EDITOR_SYSTEM,
    userPrompt: buildEditorPrompt(topic, output),
    jsonMode: true,
    maxTokens: 8192,
    temperature: 0.6, // slightly higher for voice/style
  });

  const edited = parseJsonResponse(response) as {
    executive_summary: string;
    advocate_case: string;
    skeptic_case: string;
    jaw_drop_layers: JawDropLayer[];
    open_questions: string[];
  };

  // Merge edited sections back into the full synthesized_output
  const revised: SynthesizedOutput = {
    ...output,
    executive_summary: edited.executive_summary ?? output.executive_summary,
    advocate_case: edited.advocate_case ?? output.advocate_case,
    skeptic_case: edited.skeptic_case ?? output.skeptic_case,
    jaw_drop_layers: edited.jaw_drop_layers ?? output.jaw_drop_layers,
    open_questions: edited.open_questions ?? output.open_questions,
    powerful_open_questions: (edited.open_questions ?? output.open_questions).slice(0, 5),
  };

  // ── Visual Strategy Agent (Gemini — non-fatal) ────────────────────────────
  let visualStrategy: string | undefined;
  try {
    const vsResponse = await queryGemini({
      provider: 'gemini',
      systemPrompt: VISUAL_STRATEGY_SYSTEM,
      userPrompt: buildVisualStrategyPrompt(revised),
      jsonMode: false,
      maxTokens: 3000,
      temperature: 0.4,
    });
    visualStrategy = vsResponse.text.trim() || undefined;
  } catch (err) {
    console.error('[editor-pass] Visual Strategy Agent failed (non-fatal):', err);
  }

  let finalOutput: SynthesizedOutput = {
    ...revised,
    ...(visualStrategy ? { visual_strategy: visualStrategy } : {}),
  };

  // This voice pass rewrites executive_summary/advocate_case/skeptic_case/
  // jaw_drop_layers from scratch, which wipes any [n] citation markers assembly
  // inserted. Re-annotate the rewritten prose against the unchanged source list.
  try {
    finalOutput = await annotateSynthesizedProse(finalOutput);
  } catch (err) {
    console.warn('[editor-pass] re-annotating citations after voice pass failed (non-fatal):', err instanceof Error ? err.message : err);
  }

  // Deterministic backstop: strip any em/en dashes the voice pass slipped in
  // despite the house-style instruction, so published text is never dependent
  // on the model actually obeying "never".
  finalOutput = sanitizeProseDeep(finalOutput);

  const { error: updateError } = await supabase
    .from('topic_dossiers')
    .update({
      synthesized_output: finalOutput,
      updated_at: new Date().toISOString(),
    })
    .eq('topic', topic);

  if (updateError) throw new Error(`Failed to update dossier: ${updateError.message}`);

  // ── Component recommendations (best-effort, non-fatal) ───────────────────
  try {
    const recommendations = pickComponents(finalOutput);
    await supabase
      .from('topic_dossiers')
      .update({ recommended_components: recommendations })
      .eq('topic', topic);
  } catch (err) {
    console.error('[editor-pass] Component picker failed (non-fatal):', err);
  }

  // ── Quick Brief generation (best-effort, non-fatal) ───────────────────────
  let quickBriefGenerated = false;
  try {
    const briefResponse = await queryClaude({
      provider: 'claude',
      systemPrompt: `You are a senior editor at Unraveled. Write a quick brief: a 250 to 350 word summary that a busy reader can absorb in 90 seconds. Style: confident, precise, no filler. Lead with the single most important finding. End with one sentence that captures why this question still matters. Never use em dashes or en dashes. Never mention scores, confidence values, finding IDs, agents, analysts or how the research was produced. Only state what the summary and findings below support. Return only the brief text, no heading, no JSON.`,
      userPrompt: `Topic: ${finalOutput.title}

Executive Summary:
${finalOutput.executive_summary}

Key jaw-drop findings:
${(finalOutput.jaw_drop_layers ?? []).slice(0, 3).map((l) => `- ${l.title}: ${l.content?.slice(0, 200)}`).join('\n')}

Traditions: ${(finalOutput.traditions_analyzed ?? []).join(', ')}

Write the quick brief now.`,
      jsonMode: false,
      maxTokens: 1500,
      temperature: 0.5,
    });

    const briefText = stripPipelineArtifacts(stripTypographicDashes(briefResponse.text.trim()));
    // A brief cut off mid-sentence is worse than none
    if (briefText.length > 100 && briefResponse.stopReason !== 'max_tokens' && /[.!?"')\]]$/.test(briefText)) {
      await supabase
        .from('topic_dossiers')
        .update({ quick_brief: briefText })
        .eq('topic', topic);
      quickBriefGenerated = true;
    }
  } catch (err) {
    console.error('[editor-pass] Quick brief generation failed (non-fatal):', err);
  }

  // ── Entity + relationship extraction (best-effort, non-fatal) ──────────────
  // These populate the knowledge graph: entities first, then the proposed edges
  // between them. A graph failure must never fail the article.
  let extractionResult = null;
  let relationshipResult = null;
  try {
    const findings = await getFindingsBySession(job.session_id);
    extractionResult = await extractAndQueueEntities(job.session_id, topic, revised, findings, dossier.id);
    if (extractionResult) {
      relationshipResult = await extractAndQueueRelationships(
        job.session_id,
        topic,
        [...extractionResult.people.map((p) => p.name), ...extractionResult.institutions.map((i) => i.name)],
        findings,
      );
    }
  } catch (err) {
    console.error('[editor-pass] Entity/relationship extraction failed (non-fatal):', err);
  }

  return {
    topic,
    sections_edited: ['executive_summary', 'advocate_case', 'skeptic_case', 'jaw_drop_layers', 'open_questions'],
    visual_strategy_generated: !!visualStrategy,
    quick_brief_generated: quickBriefGenerated,
    input_tokens: response.inputTokens,
    output_tokens: response.outputTokens,
    entities: extractionResult
      ? {
          created_people: extractionResult.created_people,
          linked_people: extractionResult.linked_people,
          created_institutions: extractionResult.created_institutions,
          linked_institutions: extractionResult.linked_institutions,
        }
      : null,
    relationships: relationshipResult
      ? {
          proposed: relationshipResult.proposed,
          auto_approved: relationshipResult.auto_approved,
          queued: relationshipResult.queued,
        }
      : null,
  };
}
