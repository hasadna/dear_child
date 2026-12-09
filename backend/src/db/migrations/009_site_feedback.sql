-- ============================================================================
-- Migration 009: Anonymous Site Feedback & Admin Moderation Grants
-- פרויקט "ילדי היקר" (hasadna/dear_child)
-- Zero-PII: אין שדות מייל, שם, טלפון או IP.
-- ============================================================================

CREATE TABLE IF NOT EXISTS app_private.site_feedback (
    feedback_id     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category        TEXT NOT NULL CHECK (category IN (
        'site_bug',
        'improvement_suggestion',
        'question_or_feature',
        'general_other'
    )),
    message_text    TEXT NOT NULL CHECK (
        char_length(trim(message_text)) >= 5 AND char_length(message_text) <= 2000
    ),
    viewport_kind   TEXT NOT NULL DEFAULT 'unknown' CHECK (
        viewport_kind IN ('mobile', 'tablet', 'desktop', 'unknown')
    ),
    status          TEXT NOT NULL DEFAULT 'new' CHECK (
        status IN ('new', 'resolved', 'archived')
    ),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_site_feedback_status_created
    ON app_private.site_feedback (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_site_feedback_category_created
    ON app_private.site_feedback (category, created_at DESC);

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_backend_write') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON app_private.site_feedback TO app_backend_write;
        GRANT SELECT, UPDATE, DELETE ON app_private.correction_requests TO app_backend_write;
        GRANT SELECT, UPDATE ON app_private.survey_submissions TO app_backend_write;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_etl') THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON app_private.site_feedback TO app_etl;
    END IF;
END
$$;
