-- ============================================================================
-- Migration 011: Neighborhoods Geo-Dictionary & Kind-Aware Geocode Cache
-- פרויקט "ילדי היקר" (hasadna/dear_child) — הפרדה בין עיר/יישוב, שכונה, רחוב וכתובת
-- ============================================================================

-- 1. מילון שכונות ארצי לחיפוש והשלמה אוטומטית מהירה (מונע סיווג שגוי של שכונות כ"רחוב/כתובת")
CREATE TABLE IF NOT EXISTS public.neighborhoods (
    neighborhood_id        SERIAL PRIMARY KEY,
    city_code              INTEGER NOT NULL REFERENCES public.cities(city_code) ON DELETE CASCADE,
    neighborhood_name_he   TEXT NOT NULL,
    neighborhood_name_norm TEXT NOT NULL,
    geom_centroid          GEOMETRY(Point, 4326),
    daycares_count         INTEGER NOT NULL DEFAULT 0,
    updated_at             DATE NOT NULL DEFAULT CURRENT_DATE,
    UNIQUE (city_code, neighborhood_name_norm)
);

CREATE INDEX IF NOT EXISTS idx_neighborhoods_city_code
    ON public.neighborhoods (city_code);

CREATE INDEX IF NOT EXISTS idx_neighborhoods_name_trgm
    ON public.neighborhoods USING GIN (neighborhood_name_norm gin_trgm_ops);

-- 2. אכלוס אוטומטי מתוך שכונות הקיימות במסגרות החינוך הרשמיות (public.daycares)
INSERT INTO public.neighborhoods (
    city_code,
    neighborhood_name_he,
    neighborhood_name_norm,
    geom_centroid,
    daycares_count
)
SELECT
    d.city_code,
    MIN(TRIM(d.neighborhood_he)) AS neighborhood_name_he,
    TRIM(REGEXP_REPLACE(REGEXP_REPLACE(TRIM(d.neighborhood_he), '["''״׳()]', '', 'g'), '[-–—\s]+', ' ', 'g')) AS neighborhood_name_norm,
    ST_Centroid(ST_Collect(d.geom)) AS geom_centroid,
    COUNT(*)::INTEGER AS daycares_count
FROM public.daycares d
JOIN public.cities c ON c.city_code = d.city_code
WHERE d.neighborhood_he IS NOT NULL
  AND LENGTH(TRIM(d.neighborhood_he)) >= 2
  AND TRIM(d.neighborhood_he) <> c.city_name_he
GROUP BY
    d.city_code,
    TRIM(REGEXP_REPLACE(REGEXP_REPLACE(TRIM(d.neighborhood_he), '["''״׳()]', '', 'g'), '[-–—\s]+', ' ', 'g'))
ON CONFLICT (city_code, neighborhood_name_norm) DO UPDATE SET
    geom_centroid = COALESCE(EXCLUDED.geom_centroid, public.neighborhoods.geom_centroid),
    daycares_count = GREATEST(EXCLUDED.daycares_count, public.neighborhoods.daycares_count),
    updated_at = CURRENT_DATE;

-- 3. אכלוס משלים מתוך רשומות מרשם הרחובות הממשלתי המסומנות במפורש כשכונה ("שכ ...", "שכונת ...")
INSERT INTO public.neighborhoods (
    city_code,
    neighborhood_name_he,
    neighborhood_name_norm,
    geom_centroid
)
SELECT
    s.city_code,
    TRIM(REGEXP_REPLACE(s.street_name_he, '^(שכונת|שכ''|שכ׳|שכ)\s+', '')) AS neighborhood_name_he,
    TRIM(REGEXP_REPLACE(s.street_name_norm, '^(שכונת|שכ)\s+', '')) AS neighborhood_name_norm,
    COALESCE(s.geom_center, c.geom_centroid) AS geom_centroid
FROM public.streets s
JOIN public.cities c ON c.city_code = s.city_code
WHERE s.street_name_he ~ '^(שכונת|שכ''|שכ׳|שכ)\s+'
  AND LENGTH(TRIM(REGEXP_REPLACE(s.street_name_norm, '^(שכונת|שכ)\s+', ''))) >= 2
ON CONFLICT (city_code, neighborhood_name_norm) DO NOTHING;

-- 4. שמירת סוג הישות הגיאוגרפית במטמון הגיאוקודינג (city / neighborhood / street / address)
ALTER TABLE public.geocode_cache
    ADD COLUMN IF NOT EXISTS location_kind TEXT;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.neighborhoods TO app_etl;
GRANT USAGE, SELECT ON SEQUENCE public.neighborhoods_neighborhood_id_seq TO app_etl, app_backend_write;
GRANT SELECT, INSERT, UPDATE ON public.neighborhoods TO app_backend_write;
GRANT SELECT ON public.neighborhoods TO app_public_ro;
