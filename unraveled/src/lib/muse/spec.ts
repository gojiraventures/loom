/**
 * Canonical, servable spec for the Muse connector API.
 *
 * Served publicly (no secret) at GET /api/muse/spec so Muse can auto-build a
 * custom connector — Markdown by default, OpenAPI 3 JSON on ?format=openapi.
 * Contains the auth SCHEME but never the secret value.
 */

export const MUSE_SPEC_VERSION = 'muse-v5.2';
const BASE_URL = 'https://www.unraveledtruth.com/api/muse';

export const MUSE_SPEC_MARKDOWN = `# UnraveledTruth Connector — API spec for Muse

An API Muse **calls** to: get content ideas, trigger UnraveledTruth to generate
on-brand social copy + visual briefs, pull that content, and — after Muse renders
a visual — pass it through a mandatory visual check **before posting**. Muse owns
all design, scheduling, posting, and analytics.

**This API is read + trigger + check ONLY. Muse can never approve, schedule,
publish, or edit content inside UnraveledTruth.**

## Connection
- Base URL: \`${BASE_URL}\`
- Auth: header \`Authorization: Bearer <MUSE_API_SECRET>\` on every request
  (the operator sets this secret; store it securely, never print it).
- Errors: 401 wrong/missing secret · 503 not configured yet · 400 bad input ·
  404 not found · 429 cost/rate limit (wait, don't hammer) · 500 server error.
  On any non-200, do not proceed.

## Workflow
1. \`GET /health\` — confirm the connection.
2. \`GET /ideas\` — choose an idea (or bring your own topic).
3. \`POST /generate\` { topic } — returns 202 + a job_id immediately; generation
   runs in the background. Poll \`GET /generate?job_id=...\` until status is
   \`done\` (or \`failed\`/\`stale\`). Send an Idempotency-Key so a retry never
   double-spends.
4. \`GET /content?topic=...\` — once the job is done, pull copy, exact on-screen
   text, structured fields, the headline kit, and any pre-rendered source images.
5. Get the visual direction:
   - still/static or carousel → \`POST /visual-brief\` { piece_id } for our exact
     house-style image prompt + layout (when source_assets is empty);
   - reel/short/video → \`POST /motion-brief\` { piece_id } for the storyboard;
   - visual_treatment=type_only → NO photo; render our words as type on the house
     background. Never invent a photo for it.
6. Render. Use the source image / our image_prompt, use ONLY the provided
   on-screen text, invent nothing.
7. \`POST /visual-qa\` { piece_id, asset_url, assets?[] } — post ONLY if it
   returns \`pass: true\`. On fail, fix per the reasons and re-check, or skip.
8. Schedule and post on your side, then \`POST /posted\` to tell us what went out.

## Endpoints
- \`GET /health\` → { ok, version }
- \`GET /ideas?limit=20\` → { count, ideas:[{ topic, title, angle, article_url,
  rationale, score, suggested_channels, source }] }
- \`POST /generate\` { topic, lead_fact? }, optional header Idempotency-Key →
  202 { job_id, status: 'queued', topic, poll }. Async; generation runs in the
  background. Optional \`lead_fact\` (or \`angle\`) biases which fact opens Day 0 —
  you know the audience, we keep copy control. 14-16 pieces across days 0-6, a
  high-pull "door fact" on Day 0, and at least one reel + one data_viz (when
  numbers exist) + one person/institution card (when named people exist). Drafts
  only; never touches approved/posted content. On 429 (cooldown/cap) read
  \`Retry-After\` / \`retry_after_seconds\`. A retry with the same Idempotency-Key,
  or a request while a job for the topic is in flight, returns the existing job.
- \`GET /generate?job_id=...\` → { job_id, topic, status, created_at, updated_at,
  ... }. status is queued | running | done | partial | failed | stale. \`done\`
  carries pieces_generated, by_platform, piece_ids, facts, door_fact, notes
  (a short/uneven pack is reported here, not returned silently), repetition_report.
  \`partial\` means a platform leg failed even after a retry (e.g. zero Instagram);
  the result is still attached but you should RERUN with a fresh Idempotency-Key
  rather than publish it. failed/stale carry \`error\`. Poll until done.
- \`GET /content?topic=&platform=&status=draft&limit=100\` → { topic, article_url,
  count, pieces:[{ id, platform, content_type, format, day_offset, status, copy,
  on_screen_text, visual_treatment, link_rule, hashtags, alt_text, headline_kit,
  fact_ids, hook_fact_id, entities, data_points, video_beats, source_assets,
  article_url }] }. \`format\` adds reel (video), data_viz, person_card,
  institution_card. \`video_beats\` (reels) are ordered { on_screen_text,
  voiceover } beats; \`data_points\` (data_viz) are { label, value, unit, date,
  source_note } — the only numbers to print; \`entities\` name the people /
  institutions (render person/institution cards as TYPE, never a fabricated
  face). \`on_screen_text.kind\` is slides | thread | pullquote | caption — render
  ONLY these words. The cover slide header and static on-screen text ARE the
  headline. \`visual_treatment\` is photo | type_only | chart | timeline | map |
  split_advocate_skeptic; type_only means do NOT generate a photo.
  \`source_assets\` (when present) are our approved rendered images — build FROM
  them. When it is EMPTY and the piece needs a visual (\`needs_visual_brief\` is
  true, i.e. visual_treatment photo/chart), call POST /visual-brief for our
  house-style prompt and render to it — that is the intended path; we do not ship
  stock photos. \`link_rule\` is article_url | link_in_bio | none. \`hashtags\` is [] for
  Facebook. \`headline_kit\` is { headline, supporting_line, share_trigger,
  click_promise } — a scroll-stopper headline (true, no hype) plus sharing/CTR
  framing. Facts carry stable ids for repetition/performance tracking.
- \`POST /visual-brief\` { piece_id } → { piece_id, visual_treatment, visual_brief }.
  House-style art direction for a still/carousel: image_prompt, layout, palette,
  dimensions, visual_note. Render to this. The score is never included.
- \`POST /motion-brief\` { piece_id } → { piece_id, motion_brief }. On-demand
  shot-by-shot storyboard for a reel / motion graphic: on-screen text locked to
  our copy, animating our source image, calm editorial motion. The rendered video
  still must pass /visual-qa before posting.
- \`POST /visual-qa\` { piece_id, asset_url | asset_base64, asset_mime?,
  assets?:[{ url | base64, mime? }], revision? } → { pass, reasons, piece_id,
  revision, asset_hash, assets_reviewed }. The gate. Pass \`assets[]\` for the
  other slides of a carousel or keyframes of a video — any one failing fails the
  set. Post only when pass=true. \`asset_hash\` binds the verdict to the exact
  asset+revision; re-render and re-check if either changes. "When in doubt, it fails."
- \`POST /posted\` { piece_id, platform, platform_post_id, url?, posted_at? } →
  { ok, recorded, duplicate }. Record-only callback AFTER you post. Idempotent
  (deduped on platform + post id). Feeds performance back into /ideas. This is the
  ONLY write you make, and it records only an analytics row — never content,
  approval, schedule, or publish state.

## Brand rules when rendering
- Editorial, restrained, photographic, quietly mysterious (National Geographic ×
  The Economist). Not flashy, meme-like, clickbait, or cartoonish.
- On-screen words come ONLY from \`on_screen_text\`. Never add claims, stats,
  quotes, names, dates, or any score / number-out-of-100 / internal process term.
- Depict only what the source image / article / image_prompt supports. No invented
  artifacts, people, documents, or scenes. No em/en dashes in any text.
- visual_treatment=type_only → typographic card only, never a generated photo.
`;

export function museOpenApi(): Record<string, unknown> {
  const bearer = [{ bearerAuth: [] }];
  return {
    openapi: '3.1.0',
    info: {
      title: 'UnraveledTruth Connector',
      version: MUSE_SPEC_VERSION,
      description:
        'Read + trigger + check API for the Muse agent. Get content ideas, trigger UnraveledTruth to write on-brand social copy + visual briefs, pull the content, and run a mandatory visual-QA check on rendered assets before posting. Muse owns design, scheduling, posting, and analytics. Muse cannot approve, schedule, publish, or edit content here.',
    },
    servers: [{ url: BASE_URL }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'MUSE_API_SECRET' },
      },
      schemas: {
        Idea: {
          type: 'object',
          properties: {
            topic: { type: 'string' }, title: { type: 'string' }, angle: { type: 'string' },
            article_url: { type: 'string', nullable: true }, rationale: { type: 'string' },
            score: { type: 'number' }, suggested_channels: { type: 'array', items: { type: 'string' } },
            source: { type: 'string' },
          },
        },
        VisualQaResult: {
          type: 'object',
          properties: {
            pass: { type: 'boolean' },
            reasons: { type: 'array', items: { type: 'string' } },
            piece_id: { type: 'string' },
            revision: { type: 'string', nullable: true },
            asset_hash: { type: 'string', description: 'Binds the verdict to the exact asset(s)+revision' },
            assets_reviewed: { type: 'integer' },
          },
          required: ['pass', 'reasons'],
        },
      },
    },
    security: bearer,
    paths: {
      '/health': {
        get: {
          summary: 'Confirm the connection', security: bearer,
          responses: { '200': { description: 'ok', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, version: { type: 'string' } } } } } }, '401': { description: 'Unauthorized' }, '503': { description: 'Not configured' } },
        },
      },
      '/ideas': {
        get: {
          summary: 'Ranked content ideas', security: bearer,
          parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', default: 20, maximum: 50 } }],
          responses: { '200': { description: 'ideas', content: { 'application/json': { schema: { type: 'object', properties: { count: { type: 'integer' }, ideas: { type: 'array', items: { $ref: '#/components/schemas/Idea' } } } } } } } },
        },
      },
      '/generate': {
        post: {
          summary: 'Queue async social generation for a topic (drafts only); returns a job id', security: bearer,
          parameters: [{ name: 'Idempotency-Key', in: 'header', required: false, schema: { type: 'string' }, description: 'A retry with the same key returns the original job' }],
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['topic'], properties: { topic: { type: 'string' }, lead_fact: { type: 'string', description: 'Angle hint: bias which fact opens Day 0' }, idempotency_key: { type: 'string' } } } } } },
          responses: {
            '202': { description: 'queued', content: { 'application/json': { schema: { type: 'object', properties: { job_id: { type: 'string' }, status: { type: 'string' }, topic: { type: 'string' }, poll: { type: 'string' } } } } } },
            '200': { description: 'existing job (idempotent reuse)' },
            '429': { description: 'Cost/rate limit' },
          },
        },
        get: {
          summary: 'Poll a generation job', security: bearer,
          parameters: [{ name: 'job_id', in: 'query', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'job status', content: { 'application/json': { schema: { type: 'object', properties: { job_id: { type: 'string' }, topic: { type: 'string' }, status: { type: 'string', enum: ['queued', 'running', 'done', 'partial', 'failed', 'stale'] }, pieces_generated: { type: 'integer' }, by_platform: { type: 'object' }, piece_ids: { type: 'array', items: { type: 'string' } }, facts: { type: 'integer' }, door_fact: { type: 'string', nullable: true }, notes: { type: 'array', items: { type: 'string' } }, repetition_report: { type: 'object' }, error: { type: 'string' } } } } } }, '404': { description: 'Job not found' } },
        },
      },
      '/content': {
        get: {
          summary: 'Generated pieces: copy, on-screen text, source images', security: bearer,
          parameters: [
            { name: 'topic', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'platform', in: 'query', schema: { type: 'string', enum: ['x', 'instagram', 'facebook'] } },
            { name: 'status', in: 'query', schema: { type: 'string', default: 'draft' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', default: 100, maximum: 200 } },
          ],
          responses: { '200': { description: 'content', content: { 'application/json': { schema: { type: 'object', properties: { topic: { type: 'string' }, article_url: { type: 'string', nullable: true }, count: { type: 'integer' }, pieces: { type: 'array', items: { type: 'object' } } } } } } } },
        },
      },
      '/visual-brief': {
        post: {
          summary: 'On-demand house-style visual brief for a still/carousel', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['piece_id'], properties: { piece_id: { type: 'string' } } } } } },
          responses: { '200': { description: 'brief', content: { 'application/json': { schema: { type: 'object', properties: { piece_id: { type: 'string' }, visual_treatment: { type: 'string', nullable: true }, visual_brief: { type: 'object' } } } } } } },
        },
      },
      '/motion-brief': {
        post: {
          summary: 'On-demand reel/motion storyboard for a piece', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['piece_id'], properties: { piece_id: { type: 'string' } } } } } },
          responses: { '200': { description: 'brief', content: { 'application/json': { schema: { type: 'object', properties: { piece_id: { type: 'string' }, motion_brief: { type: 'object' } } } } } } },
        },
      },
      '/visual-qa': {
        post: {
          summary: 'Check a rendered asset (or carousel/video set) before posting; post only on pass', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['piece_id'], properties: {
            piece_id: { type: 'string' }, asset_url: { type: 'string' }, asset_base64: { type: 'string' }, asset_mime: { type: 'string' },
            assets: { type: 'array', items: { type: 'object', properties: { url: { type: 'string' }, base64: { type: 'string' }, mime: { type: 'string' } } }, description: 'Additional carousel slides / video keyframes' },
            revision: { oneOf: [{ type: 'string' }, { type: 'number' }] },
          } } } } },
          responses: { '200': { description: 'verdict', content: { 'application/json': { schema: { $ref: '#/components/schemas/VisualQaResult' } } } } },
        },
      },
      '/posted': {
        post: {
          summary: 'Record-only callback after you post (idempotent)', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['piece_id', 'platform', 'platform_post_id'], properties: {
            piece_id: { type: 'string' }, platform: { type: 'string', enum: ['x', 'instagram', 'facebook', 'youtube', 'tiktok'] },
            platform_post_id: { type: 'string' }, url: { type: 'string' }, posted_at: { type: 'string', format: 'date-time' },
          } } } } },
          responses: { '200': { description: 'recorded', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, recorded: { type: 'boolean' }, duplicate: { type: 'boolean' } } } } } }, '404': { description: 'Piece not found' } },
        },
      },
      '/spec': {
        get: { summary: 'This spec (Markdown, or OpenAPI with ?format=openapi)', security: [], responses: { '200': { description: 'spec' } } },
      },
    },
  };
}
