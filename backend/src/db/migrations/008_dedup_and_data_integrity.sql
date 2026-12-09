-- ============================================================================
-- Migration 008: Deduplication, Partial Unique Symbol Guards & Data Integrity Fix
-- פרויקט "ילדי היקר" (hasadna/dear_child)
-- ============================================================================
-- מתקן באופן אוטומטי ואידמפוטנטי 4 תקלות איכות נתונים שנמצאו בביקורת הייצור:
-- 1. איחוד וכיבוי רך של כפילויות moe_symbol / mol_symbol / welfare_symbol שנוצרו מריצות ETL מקבילות,
--    כולל העברת כל דיווחי ההורים, הפניות וקישורי המקורות לרשומה הקנונית (ללא איבוד מידע וללא מחיקה פיזית).
-- 2. הוספת אינדקסים ייחודיים חלקיים (Partial UNIQUE Indexes) על סמלים רשמיים פעילים למניעת כפילויות לעתיד.
-- 3. תיקון צהרוני גילאי 3–6 שסווגו בטעות כ-symbol_regulated ל-municipal_tzaharon.
-- 4. חישוב סנטרואיד יישוב אמיתי (geom_centroid) ב-public.cities והזזת כל המסגרות מחוץ לת"א
--    שנתקעו על קואורדינטת הגיבוי של תל אביב (32.0853, 34.7818) ליישוב האמיתי שלהן.
-- 5. ניקוי שמות קוד מספריים ("200-13") וכתובות עם שם יישוב כפול ("רהט, רהט").

-- 1. פונקציית עזר חד-פעמית למיזוג כפילויות לפי עמודת סמל רשמי
DO $$
DECLARE
  v_col TEXT;
  v_dup RECORD;
  v_keeper UUID;
  v_src RECORD;
BEGIN
  FOREACH v_col IN ARRAY ARRAY['moe_symbol', 'mol_symbol', 'welfare_symbol'] LOOP
    FOR v_dup IN EXECUTE format(
      $q$
      WITH ranked AS (
        SELECT
          daycare_id,
          %1$I AS sym,
          FIRST_VALUE(daycare_id) OVER (
            PARTITION BY %1$I
            ORDER BY
              (mol_symbol IS NOT NULL) DESC,
              is_subsidized_symbol DESC,
              (full_address_public <> city_name_he AND LENGTH(full_address_public) > LENGTH(city_name_he)) DESC,
              (official_phone_public IS NOT NULL) DESC,
              (
                is_location_approximated = FALSE
                AND NOT (
                  city_code <> 5000
                  AND ABS(ST_Y(geom) - 32.0853) < 0.0002
                  AND ABS(ST_X(geom) - 34.7818) < 0.0002
                )
              ) DESC,
              (external_facility_id IS NOT NULL) DESC,
              daycare_id ASC
          ) AS keeper_id,
          ROW_NUMBER() OVER (
            PARTITION BY %1$I
            ORDER BY
              (mol_symbol IS NOT NULL) DESC,
              is_subsidized_symbol DESC,
              (full_address_public <> city_name_he AND LENGTH(full_address_public) > LENGTH(city_name_he)) DESC,
              (official_phone_public IS NOT NULL) DESC,
              (
                is_location_approximated = FALSE
                AND NOT (
                  city_code <> 5000
                  AND ABS(ST_Y(geom) - 32.0853) < 0.0002
                  AND ABS(ST_X(geom) - 34.7818) < 0.0002
                )
              ) DESC,
              (external_facility_id IS NOT NULL) DESC,
              daycare_id ASC
          ) AS rn
        FROM public.daycares
        WHERE %1$I IS NOT NULL
          AND is_active_in_registry = TRUE
      )
      SELECT daycare_id AS dup_id, keeper_id
      FROM ranked
      WHERE rn > 1
      $q$,
      v_col
    ) LOOP
      v_keeper := v_dup.keeper_id;

      SELECT * INTO v_src
      FROM public.daycares
      WHERE daycare_id = v_dup.dup_id;

      IF NOT FOUND THEN
        CONTINUE;
      END IF;

      -- העברת דיווחי הורים, פניות תיקון וקישורי מקורות לרשומה השורדת
      UPDATE app_private.survey_submissions
      SET daycare_id = v_keeper
      WHERE daycare_id = v_dup.dup_id;

      UPDATE app_private.correction_requests
      SET daycare_id = v_keeper
      WHERE daycare_id = v_dup.dup_id;

      UPDATE public.daycare_external_sources
      SET daycare_id = v_keeper
      WHERE daycare_id = v_dup.dup_id;

      -- כיבוי רך וניקוי מזהים ייחודיים מהרשומה הכפולה לפני העתקתם לשורדת
      UPDATE public.daycares
      SET
        is_active_in_registry = FALSE,
        external_facility_id = NULL,
        obudget_facility_id = NULL,
        moe_symbol = NULL,
        mol_symbol = NULL,
        welfare_symbol = NULL,
        municipal_gis_id = NULL,
        updated_at = CURRENT_DATE
      WHERE daycare_id = v_dup.dup_id;

      -- השלמת שדות חסרים ברשומה השורדת מהרשומה הכפולה
      UPDATE public.daycares
      SET
        external_facility_id = COALESCE(external_facility_id, v_src.external_facility_id),
        obudget_facility_id = COALESCE(obudget_facility_id, v_src.obudget_facility_id),
        moe_symbol = COALESCE(moe_symbol, v_src.moe_symbol),
        mol_symbol = COALESCE(mol_symbol, v_src.mol_symbol),
        welfare_symbol = COALESCE(welfare_symbol, v_src.welfare_symbol),
        municipal_gis_id = COALESCE(municipal_gis_id, v_src.municipal_gis_id),
        street_name_he = COALESCE(street_name_he, v_src.street_name_he),
        house_number_public = COALESCE(house_number_public, v_src.house_number_public),
        full_address_public = CASE
          WHEN full_address_public = city_name_he
            AND v_src.full_address_public <> v_src.city_name_he
            AND LENGTH(v_src.full_address_public) > LENGTH(v_src.city_name_he)
            THEN v_src.full_address_public
          ELSE full_address_public
        END,
        geom = CASE
          WHEN (
            is_location_approximated = TRUE
            OR (
              city_code <> 5000
              AND ABS(ST_Y(geom) - 32.0853) < 0.0002
              AND ABS(ST_X(geom) - 34.7818) < 0.0002
            )
          )
          AND v_src.is_location_approximated = FALSE
          AND NOT (
            v_src.city_code <> 5000
            AND ABS(ST_Y(v_src.geom) - 32.0853) < 0.0002
            AND ABS(ST_X(v_src.geom) - 34.7818) < 0.0002
          )
            THEN v_src.geom
          ELSE geom
        END,
        operator_entity_name = COALESCE(operator_entity_name, v_src.operator_entity_name),
        operator_corp_id = COALESCE(operator_corp_id, v_src.operator_corp_id),
        official_phone_public = COALESCE(official_phone_public, v_src.official_phone_public),
        official_capacity = COALESCE(official_capacity, v_src.official_capacity),
        is_subsidized_symbol = (is_subsidized_symbol OR v_src.is_subsidized_symbol),
        has_active_stop_order = (has_active_stop_order OR v_src.has_active_stop_order),
        has_official_sanction = (has_official_sanction OR v_src.has_official_sanction),
        official_sanction_date = COALESCE(official_sanction_date, v_src.official_sanction_date),
        official_sanction_text = COALESCE(official_sanction_text, v_src.official_sanction_text),
        updated_at = CURRENT_DATE
      WHERE daycare_id = v_keeper;
    END LOOP;
  END LOOP;
END $$;

-- 2. אינדקסים ייחודיים חלקיים (Partial UNIQUE) למניעה מבנית של כפילויות סמלים פעילים לעתיד
CREATE UNIQUE INDEX IF NOT EXISTS uq_daycares_active_moe_symbol
  ON public.daycares (moe_symbol)
  WHERE moe_symbol IS NOT NULL AND is_active_in_registry = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_daycares_active_mol_symbol
  ON public.daycares (mol_symbol)
  WHERE mol_symbol IS NOT NULL AND is_active_in_registry = TRUE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_daycares_active_welfare_symbol
  ON public.daycares (welfare_symbol)
  WHERE welfare_symbol IS NOT NULL AND is_active_in_registry = TRUE;

-- 3. תיקון צהרוני גילאי 3–6 שסווגו בטעות כ-symbol_regulated במקום municipal_tzaharon
UPDATE public.daycares
SET
  primary_track = 'municipal_tzaharon'::public.framework_track_enum,
  updated_at = CURRENT_DATE
WHERE '3_6'::public.age_group_enum = ANY(age_groups_supported)
  AND primary_track = 'symbol_regulated'::public.framework_track_enum;

-- 4. ניקוי שמות קוד מספריים ("200-13", "21-002") וכתובות עם שם יישוב כפול ("רהט, רהט")
UPDATE public.daycares
SET
  display_name = 'גן ילדים (קוד ' || TRIM(display_name) || ')',
  updated_at = CURRENT_DATE
WHERE TRIM(display_name) ~ '^\d{1,4}[-/]\d{1,4}$';

UPDATE public.daycares
SET
  full_address_public = city_name_he,
  updated_at = CURRENT_DATE
WHERE full_address_public = city_name_he || ', ' || city_name_he;

-- 5. תיקון סנטרואידים שגויים של תל אביב ב-public.cities והזזת המסגרות מחוץ לת"א למרכז היישוב האמיתי שלהן
UPDATE public.cities
SET
  geom_centroid = NULL,
  updated_at = CURRENT_DATE
WHERE city_code <> 5000
  AND geom_centroid IS NOT NULL
  AND ABS(ST_Y(geom_centroid) - 32.0853) < 0.0002
  AND ABS(ST_X(geom_centroid) - 34.7818) < 0.0002;

-- חישוב סנטרואיד חציוני אמיתי לכל יישוב מתוך המסגרות התקינות באותו יישוב
WITH real_city_centers AS (
  SELECT
    city_code,
    PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ST_Y(geom)) AS med_lat,
    PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ST_X(geom)) AS med_lng
  FROM public.daycares
  WHERE is_active_in_registry = TRUE
    AND ST_Y(geom) BETWEEN 29.4 AND 33.4
    AND ST_X(geom) BETWEEN 34.2 AND 35.9
    AND NOT (
      city_code <> 5000
      AND ABS(ST_Y(geom) - 32.0853) < 0.0002
      AND ABS(ST_X(geom) - 34.7818) < 0.0002
    )
  GROUP BY city_code
)
UPDATE public.cities c
SET
  geom_centroid = ST_SetSRID(ST_MakePoint(r.med_lng, r.med_lat), 4326),
  updated_at = CURRENT_DATE
FROM real_city_centers r
WHERE c.city_code = r.city_code
  AND c.geom_centroid IS NULL;

-- השלמת סנטרואידים ליישובים קטנים שלא היו בהם מסגרות עם קואורדינטה ישירה
UPDATE public.cities c
SET
  geom_centroid = ST_SetSRID(ST_MakePoint(v.lng, v.lat), 4326),
  updated_at = CURRENT_DATE
FROM (VALUES
  (44,   31.6083, 34.7219), -- זוהר
  (183,  32.1422, 34.9189), -- ירקונה
  (188,  32.6589, 35.5764), -- אשדות יעקב (מאוחד)
  (765,  31.8258, 34.7492), -- משגב דב
  (877,  32.3822, 34.8758), -- בית חירות
  (968,  31.1167, 34.9500), -- אבו קורינאת (שבט)
  (1067, 33.0486, 35.4119), -- דוב"ב
  (1169, 31.0844, 34.9803)  -- הוואשלה (שבט)
) AS v(city_code, lat, lng)
WHERE c.city_code = v.city_code
  AND c.geom_centroid IS NULL;

-- הזזת כל המסגרות מחוץ לת"א שנתקעו על (32.0853, 34.7818) לסנטרואיד האמיתי של היישוב שלהן
UPDATE public.daycares d
SET
  geom = c.geom_centroid,
  is_location_approximated = TRUE,
  updated_at = CURRENT_DATE
FROM public.cities c
WHERE d.city_code = c.city_code
  AND d.city_code <> 5000
  AND c.geom_centroid IS NOT NULL
  AND ABS(ST_Y(d.geom) - 32.0853) < 0.0002
  AND ABS(ST_X(d.geom) - 34.7818) < 0.0002;
