# UnraveledTruth Connector — API spec for Muse

Give this to Muse when you set up a **Custom Connector**. It describes an API
Muse **calls**. The connector's job: get content ideas, ask UnraveledTruth to
generate on-brand social copy + visual briefs, pull that content, and — after
Muse renders a visual — pass it through a mandatory visual check **before
posting**. Muse handles all design, scheduling, posting, and analytics itself.

**Muse must never assume it can approve, schedule, publish, or edit content
inside UnraveledTruth. This API is read + trigger + check only — the single
exception is `POST /posted`, an idempotent analytics callback that records what
Muse already posted (never content, approval, schedule, or publish state).**

> The always-current machine spec lives at `GET /api/muse/spec` (Markdown) or
> `GET /api/muse/spec?format=openapi` (OpenAPI 3). If this doc and that endpoint
> ever disagree, the endpoint wins.

## Connection

- **Base URL:** `https://www.unraveledtruth.com/api/muse`
- **Auth:** every request sends header `Authorization: Bearer <MUSE_API_SECRET>`
  (the operator sets this secret; store it securely, never print it).
- **Format:** JSON request and response bodies.
- **Errors:** `401` wrong/missing secret · `503` API not configured yet ·
  `400` bad input · `404` not found · `429` rate/cost limit hit (wait and retry
  later) · `500` server error. On any non-200, do not proceed.

## The required workflow

1. `GET /health` — confirm the connection.
2. `GET /ideas` — choose a content idea (or bring your own topic).
3. `POST /generate` with the idea's `topic` — UnraveledTruth writes the content
   (drafts; ~15 pieces).
4. `GET /content?topic=...` — pull the copy, the exact on-screen text, the
   structured fields, and any **pre-rendered source images**.
5. Get the visual direction for each piece:
   - still / carousel → `POST /visual-brief` for our exact house-style image
     prompt + layout (when `source_assets` is empty);
   - reel / short / video → `POST /motion-brief` for the storyboard;
   - `visual_treatment: "type_only"` → render our words as type on the house
     background; **do NOT generate a photo.**
6. Render — **use the source image / our `image_prompt`, use ONLY the provided
   on-screen text; invent nothing.**
7. `POST /visual-qa` with the rendered asset (pass `assets[]` for carousel slides
   or video frames) — **you may post ONLY if it returns `pass: true`.** If it
   fails, fix per the reasons and re-check, or skip.
8. Schedule and post on your side; then `POST /posted` so we can catch
   double-posts and feed performance back into `/ideas`.

## Endpoints

### GET /health
Returns `{ "ok": true, "version": "muse-v2" }`.

### GET /ideas?limit=20
Ranked content ideas tied to our articles.
```json
{ "count": 12, "ideas": [
  { "topic": "operation-paperclip-nazi-anti-gravity",
    "title": "Paperclip's Shadow",
    "angle": "The saucer shape migrated from sighting reports into hardware programs",
    "article_url": "https://www.unraveledtruth.com/topics/...",
    "rationale": "no social content yet; past social performed well",
    "score": 90, "suggested_channels": ["x","instagram","facebook"], "source": "internal" }
] }
```

### POST /generate
Body: `{ "topic": "<topic from an idea>" }`. Triggers our writer. Creates drafts
only; never touches already-approved/posted content. Targets ~15 varied pieces
with built-in repetition controls. Cost-guarded: on `429` read the `Retry-After`
header (or `retry_after_seconds`) and wait — it's a per-topic cooldown or a daily
cap, not an error to hammer.
```json
{ "ok": true, "topic": "...", "pieces_generated": 15,
  "by_platform": { "x": 5, "instagram": 5, "facebook": 5 },
  "piece_ids": ["..."], "facts": 8,
  "repetition_report": { "dropped_near_duplicates": 1, "fact_overuse": [],
    "hook_collisions": [], "entity_overuse": [], "machinery_flags": [] } }
```

### GET /content?topic=...&platform=&status=draft&limit=100
The generated pieces, ready to design.
```json
{ "topic": "...", "article_url": "https://.../topics/...", "count": 15,
  "pieces": [
    { "id": "uuid", "platform": "instagram", "content_type": "quote_card",
      "format": "static", "day_offset": 1, "status": "draft",
      "copy": "the full caption/body text",
      "on_screen_text": { "kind": "pullquote", "text": "the exact words that go on the image" },
      "visual_treatment": "type_only", "link_rule": "link_in_bio",
      "hashtags": ["#..."], "alt_text": "plain description of the intended image",
      "fact_ids": ["f3"], "hook_fact_id": "f3", "entities": [], "data_points": [],
      "source_assets": [ { "image_url": "https://...", "width": 1080, "height": 1350, "selected": true } ],
      "article_url": "https://.../topics/..." }
  ] }
```
- `on_screen_text.kind` is `slides` (carousel: `slides[]` of `{header,body,alt}`),
  `thread` (`posts[]`), `pullquote`, or `caption`. **Render only these words.**
- `format`: `static | carousel | video | data_viz | person_card | institution_card | thread | text_post`.
- `visual_treatment`: `photo | type_only | chart | timeline | map | split_advocate_skeptic`.
  **`type_only` means render our words as type — do NOT generate a photo.**
- `source_assets` (when present) are our approved rendered images — **build the
  visual from these; do not generate a different subject.** When empty and
  `visual_treatment` is `photo`, call `POST /visual-brief` for our image prompt.
- `link_rule`: `article_url | link_in_bio | none`. `hashtags` is `[]` for Facebook.
- `fact_ids` / `hook_fact_id` tie to the `facts` list from `/generate`, for your
  own repetition and performance tracking.

### POST /visual-brief  (for stills / carousels)
Body: `{ "piece_id": "uuid" }`. Returns our house-style art direction so you
render FROM our prompt, not an invented subject:
```json
{ "piece_id": "uuid", "visual_treatment": "photo",
  "visual_brief": { "template": "quote_card", "dimensions": "square",
    "layout": "quote_hero", "accent_color": "#C9A66B", "headline": "...",
    "image_prompt": "<exact Flux/ComfyUI house-style prompt, or null>",
    "visual_note": "one-line art-direction rationale" } }
```
The convergence score is never included. The rendered image **still must pass
`/visual-qa`** before posting.

### POST /motion-brief  (for video/reels)
Body: `{ "piece_id": "uuid" }`. Returns an on-demand shot-by-shot storyboard to
animate into a reel / motion graphic:
```json
{ "piece_id": "uuid", "motion_brief": {
  "format": "reel", "aspect_ratio": "9:16", "duration_seconds": 12,
  "scenes": [ { "index": 0, "duration_seconds": 4, "on_screen_text": "verbatim from copy",
               "visual": "push in on the source image", "motion": "slow zoom" } ],
  "audio": "low ambient drone (mood only, no spoken claims)",
  "source_asset_ref": "https://...", "notes": "" } }
```
On-screen text is locked to our copy; visuals animate our source image. The
rendered video **still must pass `/visual-qa`** before posting.

### POST /visual-qa  (the gate — call before posting)
Body: `{ "piece_id": "uuid", "asset_url": "https://your-render.png" }`
(or `"asset_base64": "...", "asset_mime": "image/png"`). For a **carousel or a
video**, pass the other slides / keyframes as
`"assets": [ { "url": "..." }, { "base64": "...", "mime": "image/png" } ]`, and
optionally your `"revision"`. Returns:
```json
{ "pass": false,
  "reasons": ["wrong subject: shows a pyramid, article is about rockets",
              "added an on-screen date not in the copy"],
  "piece_id": "uuid", "revision": "2", "asset_hash": "…", "assets_reviewed": 3 }
```
**Post only when `pass` is `true`.** Any one slide/frame failing fails the whole
set. The check fails fabricated subjects, wrong subjects, invented/altered
on-screen text, off-brand/sensationalist treatments, and garbled AI text. "When
in doubt, it fails" — re-render to the brief. `asset_hash` binds the verdict to
the exact asset(s) + revision; if you re-render, re-check.

### POST /posted  (record-only callback — after you post)
Body: `{ "piece_id": "uuid", "platform": "instagram",
  "platform_post_id": "17895...", "url": "https://...", "posted_at": "2026-12-22T18:00:00Z" }`.
Idempotent (deduped on platform + post id), so retries are safe. Returns
`{ "ok": true, "recorded": true, "duplicate": false }`. This lets us catch
double-posts and feed format performance back into `/ideas`. It records an
analytics row only — never content, approval, schedule, or publish state.

## Brand rules Muse must honor when rendering

- Editorial, restrained, photographic, quietly mysterious (think National
  Geographic × The Economist). **Not** flashy, meme-like, clickbait, or cartoonish.
- On-screen words come **only** from `on_screen_text`. Never add claims, stats,
  quotes, names, or dates.
- Depict only what the source image / article supports. No invented artifacts,
  people, documents, or scenes. No em/en dashes in any text.
