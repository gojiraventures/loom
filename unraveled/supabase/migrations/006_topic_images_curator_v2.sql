-- ── topic_images: Visual Curator v2 accuracy + provenance columns ────────────
-- Adds the fields the accuracy-first judge writes, a provenance record every
-- image must carry, and a pending_review status for candidates the judge could
-- not evaluate. All additive. Legacy rows keep NULLs and curator_version 1.

ALTER TABLE topic_images
  ADD COLUMN IF NOT EXISTS tier             TEXT,          -- evidence | context | illustration
  ADD COLUMN IF NOT EXISTS depicted_culture TEXT,
  ADD COLUMN IF NOT EXISTS depicted_period  TEXT,
  ADD COLUMN IF NOT EXISTS is_real_object   BOOLEAN,
  ADD COLUMN IF NOT EXISTS accuracy_verdict TEXT,          -- match | partial | mismatch | unknown
  ADD COLUMN IF NOT EXISTS accuracy_reason  TEXT,
  ADD COLUMN IF NOT EXISTS content_flags    TEXT[],
  ADD COLUMN IF NOT EXISTS reject_reason    TEXT,
  ADD COLUMN IF NOT EXISTS curator_version  SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS provenance       JSONB;

-- Guard the enumerations so a bad model response cannot write junk values.
ALTER TABLE topic_images DROP CONSTRAINT IF EXISTS topic_images_tier_check;
ALTER TABLE topic_images ADD CONSTRAINT topic_images_tier_check
  CHECK (tier IS NULL OR tier IN ('evidence', 'context', 'illustration'));

ALTER TABLE topic_images DROP CONSTRAINT IF EXISTS topic_images_accuracy_check;
ALTER TABLE topic_images ADD CONSTRAINT topic_images_accuracy_check
  CHECK (accuracy_verdict IS NULL OR accuracy_verdict IN ('match', 'partial', 'mismatch', 'unknown'));

-- Status: allow pending_review. If a status check constraint exists under the
-- default name it is replaced; if it exists under another name, drop it by hand
-- and re-run this block.
ALTER TABLE topic_images DROP CONSTRAINT IF EXISTS topic_images_status_check;
ALTER TABLE topic_images ADD CONSTRAINT topic_images_status_check
  CHECK (status IN ('suggested', 'approved', 'rejected', 'pending_review'));

-- Illustration can never be the hero. Enforced in the database, not only the UI.
ALTER TABLE topic_images DROP CONSTRAINT IF EXISTS topic_images_no_featured_illustration;
ALTER TABLE topic_images ADD CONSTRAINT topic_images_no_featured_illustration
  CHECK (NOT (featured IS TRUE AND tier = 'illustration'));

CREATE INDEX IF NOT EXISTS idx_topic_images_topic_status ON topic_images(topic, status);
CREATE INDEX IF NOT EXISTS idx_topic_images_tier ON topic_images(tier);

COMMENT ON COLUMN topic_images.tier IS 'evidence = photo of a real object/site/document; context = map, data, real-place imagery; illustration = artwork, engraving, reconstruction, mood';
COMMENT ON COLUMN topic_images.provenance IS 'Source, license, attribution, query and judged_at captured at curation time. Required for any image that reaches the site or the video engine.';
