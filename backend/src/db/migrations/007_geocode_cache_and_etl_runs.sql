-- ============================================================================
-- Migration 007: Geocode Cache (0 NIS Nominatim) & ETL Sync Audit Log
-- פרויקט "ילדי היקר" (hasadna/dear_child) — D-25, D-26, D-38
-- ============================================================================

-- 1. מטמון גיאוקודינג מקומי (מונע קריאות חוזרות ל-Nominatim ושומר על <= 1 req/sec)
CREATE TABLE IF NOT EXISTS public.geocode_cache (
    address_key     TEXT PRIMARY KEY,               -- מפתח קנוני: "<city_code>:<street_norm>:<house_num>"
    city_code       INTEGER REFERENCES public.cities(city_code) ON DELETE SET NULL,
    query_text      TEXT NOT NULL,
    lat             DOUBLE PRECISION,
    lng             DOUBLE PRECISION,
    provider        TEXT NOT NULL DEFAULT 'nominatim',
    found           BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_geocode_cache_city ON public.geocode_cache (city_code);

-- 2. יומן ריצות ETL למעקב, שקיפות ומנגנון הגנה (Safety Threshold)
CREATE TABLE IF NOT EXISTS app_private.etl_sync_runs (
    run_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sync_mode       TEXT NOT NULL CHECK (sync_mode IN ('daily', 'weekly', 'monthly', 'full', 'manual')),
    started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at     TIMESTAMPTZ,
    status          TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'partial', 'failed')),
    summary         JSONB NOT NULL DEFAULT '{}'::JSONB
);

CREATE INDEX IF NOT EXISTS idx_etl_sync_runs_started ON app_private.etl_sync_runs (started_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.geocode_cache TO app_etl;
GRANT SELECT, INSERT, UPDATE ON public.geocode_cache TO app_backend_write;
GRANT SELECT ON public.geocode_cache TO app_public_ro;
GRANT SELECT, INSERT, UPDATE ON app_private.etl_sync_runs TO app_etl;
