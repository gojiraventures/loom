# UnraveledTruth Connector — API spec for Muse

Give this to Muse when you set up a **Custom Connector**. It describes an API
Muse **calls**. The connector's job: get content ideas, ask UnraveledTruth to
generate on-brand social copy + visual briefs, pull that content, and — after
Muse renders a visual — pass it through a mandatory visual check **before
posting**. Muse handles all design, scheduling, posting, and analytics itself.

**Muse must never assume it can approve, schedule, publish, or edit content
inside UnraveledTruth. This API is read + trigger + check only.**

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
3. `POST /generate` with the idea's `topic` — UnraveledTruth writes the content.
4. `GET /content?topic=...` — pull the copy, the exact on-screen text, and the
   **source images to compose/animate from**.
5. Render the design/video/motion graphic — **use the provided source image and
   use ONLY the provided on-screen text; invent nothing.**
6. `POST /visual-qa` with the rendered asset — **you may post ONLY if it returns
   `pass: true`.** If it fails, fix per the reasons and re-check, or skip.
7. Schedule and post on your side; track analytics on your side.

## Endpoints

### GET /health
Returns `{ "ok": true, "version": "muse-v1" }`.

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
only; never touches already-approved/posted content. Cost-guarded (may return
429 — that's a cooldown or daily cap, not an error to hammer).
```json
{ "ok": true, "topic": "...", "pieces_generated": 25,
  "by_platform": { "x": 11, "instagram": 6, "facebook": 8 },
  "piece_ids": ["..."] }
```

### GET /content?topic=...&platform=&status=draft&limit=100
The generated pieces, ready to design.
```json
{ "topic": "...", "article_url": "https://.../topics/...", "count": 25,
  "pieces": [
    { "id": "uuid", "platform": "instagram", "content_type": "quote_card",
      "day_offset": 1, "status": "draft",
      "copy": "the full caption/body text",
      "on_screen_text": { "kind": "pullquote", "text": "the exact words that go on the image" },
      "source_assets": [ { "image_url": "https://...", "width": 1080, "height": 1350, "selected": true } ],
      "article_url": "https://.../topics/..." }
  ] }
```
`on_screen_text.kind` is one of `slides` (carousel: `slides[]` of `{header,body}`),
`thread` (`posts[]`), `pullquote`, or `caption`. **Render only these words.**
`source_assets` are our approved images — **build the visual from these, do not
generate a different subject.**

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
(or `"asset_base64": "...", "asset_mime": "image/png"`).
Returns:
```json
{ "pass": false, "reasons": ["wrong subject: shows a pyramid, article is about rockets",
                              "added an on-screen date not in the copy"] }
```
**Post only when `pass` is `true`.** The check fails fabricated subjects, wrong
subjects, invented/altered on-screen text, off-brand/sensationalist treatments,
and garbled AI text. "When in doubt, it fails" — re-render to the brief.

## Brand rules Muse must honor when rendering

- Editorial, restrained, photographic, quietly mysterious (think National
  Geographic × The Economist). **Not** flashy, meme-like, clickbait, or cartoonish.
- On-screen words come **only** from `on_screen_text`. Never add claims, stats,
  quotes, names, or dates.
- Depict only what the source image / article supports. No invented artifacts,
  people, documents, or scenes. No em/en dashes in any text.
