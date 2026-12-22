/**
 * Canonical, servable spec for the Muse connector API.
 *
 * Served publicly (no secret) at GET /api/muse/spec so Muse can auto-build a
 * custom connector — Markdown by default, OpenAPI 3 JSON on ?format=openapi.
 * Contains the auth SCHEME but never the secret value.
 */

export const MUSE_SPEC_VERSION = 'muse-v1';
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
3. \`POST /generate\` { topic } — UnraveledTruth writes the content.
4. \`GET /content?topic=...\` — pull copy, exact on-screen text, and source images.
5. Render the design/video — use the source image, use ONLY the provided
   on-screen text, invent nothing.
6. \`POST /visual-qa\` { piece_id, asset_url } — post ONLY if it returns
   \`pass: true\`. On fail, fix per the reasons and re-check, or skip.
7. Schedule, post, and track analytics on your side.

## Endpoints
- \`GET /health\` → { ok, version }
- \`GET /ideas?limit=20\` → { count, ideas:[{ topic, title, angle, article_url,
  rationale, score, suggested_channels, source }] }
- \`POST /generate\` { topic } → { ok, topic, pieces_generated, by_platform, piece_ids }.
  Drafts only; never touches approved/posted content. May return 429 (cooldown/cap).
- \`GET /content?topic=&platform=&status=draft&limit=100\` → { topic, article_url,
  count, pieces:[{ id, platform, content_type, day_offset, status, copy,
  on_screen_text, source_assets, article_url }] }. \`on_screen_text.kind\` is
  slides | thread | pullquote | caption — render ONLY these words. \`source_assets\`
  are our approved images — build the visual FROM them, don't invent a subject.
- \`POST /motion-brief\` { piece_id } → { piece_id, motion_brief }. On-demand
  shot-by-shot storyboard for a reel / motion graphic: on-screen text locked to
  our copy, animating our source image, calm editorial motion. Use when making
  video. The rendered video still must pass /visual-qa before posting.
- \`POST /visual-qa\` { piece_id, asset_url | asset_base64, asset_mime? } →
  { pass, reasons }. The gate. Post only when pass=true. Fails fabricated/wrong
  subjects, invented or altered on-screen text, off-brand treatments, garbled AI
  text. "When in doubt, it fails."

## Brand rules when rendering
- Editorial, restrained, photographic, quietly mysterious (National Geographic ×
  The Economist). Not flashy, meme-like, clickbait, or cartoonish.
- On-screen words come ONLY from \`on_screen_text\`. Never add claims, stats,
  quotes, names, or dates.
- Depict only what the source image / article supports. No invented artifacts,
  people, documents, or scenes. No em/en dashes in any text.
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
          properties: { pass: { type: 'boolean' }, reasons: { type: 'array', items: { type: 'string' } } },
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
          summary: 'Trigger social generation for a topic (drafts only)', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['topic'], properties: { topic: { type: 'string' } } } } } },
          responses: { '200': { description: 'generated', content: { 'application/json': { schema: { type: 'object', properties: { ok: { type: 'boolean' }, topic: { type: 'string' }, pieces_generated: { type: 'integer' }, by_platform: { type: 'object' }, piece_ids: { type: 'array', items: { type: 'string' } } } } } } }, '429': { description: 'Cost/rate limit' } },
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
      '/motion-brief': {
        post: {
          summary: 'On-demand reel/motion storyboard for a piece', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['piece_id'], properties: { piece_id: { type: 'string' } } } } } },
          responses: { '200': { description: 'brief', content: { 'application/json': { schema: { type: 'object', properties: { piece_id: { type: 'string' }, motion_brief: { type: 'object' } } } } } } },
        },
      },
      '/visual-qa': {
        post: {
          summary: 'Check a rendered asset before posting (post only on pass)', security: bearer,
          requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['piece_id'], properties: { piece_id: { type: 'string' }, asset_url: { type: 'string' }, asset_base64: { type: 'string' }, asset_mime: { type: 'string' } } } } } },
          responses: { '200': { description: 'verdict', content: { 'application/json': { schema: { $ref: '#/components/schemas/VisualQaResult' } } } } },
        },
      },
      '/spec': {
        get: { summary: 'This spec (Markdown, or OpenAPI with ?format=openapi)', security: [], responses: { '200': { description: 'spec' } } },
      },
    },
  };
}
