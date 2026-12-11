import pg from 'pg';

export interface LocationReconcileSummary {
  resetExtremeOutliers: number;
  matchedExactHouse: number;
  matchedFromGeocodeCache: number;
  matchedStreetAverage: number;
  markedCentroidApproximated: number;
}

export interface OutOfCityRejectSummary {
  rejectedCacheEntries: number;
  resetDaycares: number;
}

/**
 * ביטול תוצאות גיאוקודינג שנפלו ביישוב אחר (רחוב בשם זהה בעיר אחרת, או יישוב הומונימי כמו טמרה/ג'ת).
 * עד היום Nominatim אומת רק מול גבולות המדינה, ולכן למשל "ברכה 1, ברכה" מוקם ברחוב ברכה בתל אביב.
 * 1) מסמן ב-public.geocode_cache כל תוצאת 'nominatim' שרחוקה יותר מ-maxKm ממרכז היישוב כ-found = FALSE
 *    (provider = 'nominatim_rejected_far'), כך ששלב הניסיון החוזר ינסה אותה שוב עם אימות שם היישוב.
 * 2) מחזיר למרכז היישוב (is_location_approximated = TRUE) מוסדות שקיבלו בדיוק את הנקודה השגויה הזו.
 * קואורדינטות רשמיות מהמאגרים הממשלתיים לא נוגעות — רק תוצאות שאנחנו גיאוקדנו.
 */
export async function rejectOutOfCityGeocodes(
  client: Pick<pg.Client, 'query'>,
  maxKm = 15
): Promise<OutOfCityRejectSummary> {
  const resetRes = await client.query(
    `
    WITH far AS (
      SELECT gc.address_key, gc.lat, gc.lng, c.geom_centroid
      FROM public.geocode_cache gc
      JOIN public.cities c ON c.city_code = gc.city_code
      WHERE gc.found = TRUE
        AND gc.provider = 'nominatim'
        AND gc.address_key ~ '^[0-9]+:'
        AND gc.lat IS NOT NULL AND gc.lng IS NOT NULL
        AND c.geom_centroid IS NOT NULL
        AND ST_DistanceSphere(ST_SetSRID(ST_MakePoint(gc.lng, gc.lat), 4326), c.geom_centroid) > $1 * 1000
    )
    UPDATE public.daycares d
    SET geom = far.geom_centroid,
        is_location_approximated = TRUE,
        updated_at = CURRENT_DATE
    FROM far
    WHERE far.address_key = (d.city_code::TEXT || ':' || trim(d.street_name_he) || ':' || COALESCE(trim(d.house_number_public), ''))
      AND d.geom IS NOT NULL
      AND ABS(ST_Y(d.geom) - far.lat) < 0.00001
      AND ABS(ST_X(d.geom) - far.lng) < 0.00001
    `,
    [maxKm]
  );

  const cacheRes = await client.query(
    `
    UPDATE public.geocode_cache gc
    SET found = FALSE,
        lat = NULL,
        lng = NULL,
        provider = 'nominatim_rejected_far',
        updated_at = NOW()
    FROM public.cities c
    WHERE c.city_code = gc.city_code
      AND gc.found = TRUE
      AND gc.provider = 'nominatim'
      AND gc.address_key ~ '^[0-9]+:'
      AND gc.lat IS NOT NULL AND gc.lng IS NOT NULL
      AND c.geom_centroid IS NOT NULL
      AND ST_DistanceSphere(ST_SetSRID(ST_MakePoint(gc.lng, gc.lat), 4326), c.geom_centroid) > $1 * 1000
    `,
    [maxKm]
  );

  return {
    rejectedCacheEntries: cacheRes.rowCount || 0,
    resetDaycares: resetRes.rowCount || 0,
  };
}

/**
 * שלב טיוב קואורדינטות פנימי (0 בקשות רשת, רץ בתוך שניות בסוף ה-ETL או ידנית):
 * 0) מחזיר למרכז היישוב (is_location_approximated = TRUE) חריגות קיצוניות (>20 ק״מ ממרכז היישוב),
 *    כולל קואורדינטות שגויות מהמאגרים הממשלתיים (כגון גנים מהגליל שהגיעו עם נ.צ. באילת),
 *    ורק ביישובים שבהם למרכז היישוב יש רוב תומך (>=2 מוסדות ולפחות 50% בתוך 20 ק״מ).
 * 1) מעתיק קואורדינטות מדויקות ממוסדות שכבר מופו באותו city_code + street + house_number.
 * 2) משלים כתובות מתוך public.geocode_cache הקיים (כתובות שפוענחו בעבר).
 * 3) מפזר מוסדות שנתקעו על צנטרואיד עיר (כגון mol_daycare) למרכז הרחוב האמיתי שלהם מתוך גנים ממופים באותו רחוב.
 * 4) מסמן במפורש is_location_approximated = TRUE לכל מוסד שנותר על צנטרואיד העיר.
 */
export async function reconcileCentroidCoordinatesFromKnownStreets(
  client: Pick<pg.Client, 'query'>,
  extremeOutlierMaxKm = 20
): Promise<LocationReconcileSummary> {
  // 0. איפוס חריגות קיצוניות (>20 ק״מ ממרכז היישוב), כולל שגיאות שמגיעות ישירות מהמאגרים הממשלתיים
  const outlierRes = await client.query(
    `
    WITH trusted_cities AS (
      SELECT c.city_code, c.geom_centroid
      FROM public.cities c
      JOIN public.daycares d
        ON d.city_code = c.city_code
       AND d.is_active_in_registry = TRUE
       AND d.geom IS NOT NULL
      WHERE c.geom_centroid IS NOT NULL
      GROUP BY c.city_code, c.geom_centroid
      HAVING COUNT(*) FILTER (WHERE ST_DistanceSphere(d.geom, c.geom_centroid) <= $1 * 1000) >= 2
         AND COUNT(*) FILTER (WHERE ST_DistanceSphere(d.geom, c.geom_centroid) <= $1 * 1000)
             >= COUNT(*) FILTER (WHERE ST_DistanceSphere(d.geom, c.geom_centroid) > $1 * 1000)
    )
    UPDATE public.daycares d
    SET geom = tc.geom_centroid,
        is_location_approximated = TRUE,
        updated_at = CURRENT_DATE
    FROM trusted_cities tc
    WHERE d.city_code = tc.city_code
      AND d.geom IS NOT NULL
      AND ST_DistanceSphere(d.geom, tc.geom_centroid) > $1 * 1000
    `,
    [extremeOutlierMaxKm]
  );

  // 1. התאמה מדויקת לפי עיר + רחוב + מספר בית מתוך מוסדות ממופים שאינם על צנטרואיד העיר
  const exactRes = await client.query(`
    WITH known_houses AS (
      SELECT
        d.city_code,
        lower(trim(d.street_name_he)) AS st_norm,
        lower(trim(d.house_number_public)) AS num_norm,
        AVG(ST_Y(d.geom)) AS avg_lat,
        AVG(ST_X(d.geom)) AS avg_lng
      FROM public.daycares d
      JOIN public.cities c ON c.city_code = d.city_code
      WHERE d.geom IS NOT NULL
        AND c.geom_centroid IS NOT NULL
        AND d.street_name_he IS NOT NULL AND length(trim(d.street_name_he)) > 1
        AND d.house_number_public IS NOT NULL AND length(trim(d.house_number_public)) > 0
        AND d.is_location_approximated = FALSE
        AND NOT (
          ABS(ST_Y(d.geom) - ST_Y(c.geom_centroid)) < 0.0002
          AND ABS(ST_X(d.geom) - ST_X(c.geom_centroid)) < 0.0002
        )
      GROUP BY d.city_code, lower(trim(d.street_name_he)), lower(trim(d.house_number_public))
    ),
    targets AS (
      SELECT d.daycare_id, kh.avg_lat, kh.avg_lng
      FROM public.daycares d
      JOIN public.cities c ON c.city_code = d.city_code
      JOIN known_houses kh
        ON kh.city_code = d.city_code
       AND kh.st_norm = lower(trim(d.street_name_he))
       AND kh.num_norm = lower(trim(d.house_number_public))
      WHERE d.geom IS NOT NULL
        AND c.geom_centroid IS NOT NULL
        AND (
          d.is_location_approximated = TRUE
          OR (
            ABS(ST_Y(d.geom) - ST_Y(c.geom_centroid)) < 0.0002
            AND ABS(ST_X(d.geom) - ST_X(c.geom_centroid)) < 0.0002
          )
        )
    )
    UPDATE public.daycares d
    SET geom = ST_SetSRID(ST_MakePoint(t.avg_lng, t.avg_lat), 4326),
        is_location_approximated = FALSE,
        updated_at = CURRENT_DATE
    FROM targets t
    WHERE d.daycare_id = t.daycare_id
  `);

  // 2. השלמה מתוך public.geocode_cache הקיים (0 בקשות רשת)
  const cacheRes = await client.query(`
    WITH targets AS (
      SELECT d.daycare_id, gc.lat, gc.lng,
             (COALESCE(gc.provider, '') = 'nominatim_v2_street') AS is_street_level
      FROM public.daycares d
      JOIN public.cities c ON c.city_code = d.city_code
      JOIN public.geocode_cache gc
        ON gc.address_key = (d.city_code::TEXT || ':' || trim(d.street_name_he) || ':' || COALESCE(trim(d.house_number_public), ''))
      WHERE d.geom IS NOT NULL
        AND c.geom_centroid IS NOT NULL
        AND d.street_name_he IS NOT NULL AND length(trim(d.street_name_he)) > 1
        AND gc.lat IS NOT NULL AND gc.lng IS NOT NULL
        AND (
          d.is_location_approximated = TRUE
          OR (
            ABS(ST_Y(d.geom) - ST_Y(c.geom_centroid)) < 0.0002
            AND ABS(ST_X(d.geom) - ST_X(c.geom_centroid)) < 0.0002
          )
        )
        -- מדלגים על מוסדות שכבר ממוקמים ברמת רחוב בדיוק בנקודה הזו (מונע עדכונים ריקים בכל ריצה)
        AND NOT (
          COALESCE(gc.provider, '') = 'nominatim_v2_street'
          AND ABS(ST_Y(d.geom) - gc.lat) < 0.000001
          AND ABS(ST_X(d.geom) - gc.lng) < 0.000001
        )
    )
    UPDATE public.daycares d
    SET geom = ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326),
        is_location_approximated = t.is_street_level,
        updated_at = CURRENT_DATE
    FROM targets t
    WHERE d.daycare_id = t.daycare_id
  `);

  // 3. פיזור מוסדות שיושבים על צנטרואיד עיר אל מרכז הרחוב האמיתי שלהם (מתוך גנים ממופים באותו רחוב ועיר)
  const streetRes = await client.query(`
    WITH known_streets AS (
      SELECT
        d.city_code,
        lower(trim(d.street_name_he)) AS st_norm,
        AVG(ST_Y(d.geom)) AS avg_lat,
        AVG(ST_X(d.geom)) AS avg_lng
      FROM public.daycares d
      JOIN public.cities c ON c.city_code = d.city_code
      WHERE d.geom IS NOT NULL
        AND c.geom_centroid IS NOT NULL
        AND d.street_name_he IS NOT NULL AND length(trim(d.street_name_he)) > 1
        AND NOT (
          ABS(ST_Y(d.geom) - ST_Y(c.geom_centroid)) < 0.0002
          AND ABS(ST_X(d.geom) - ST_X(c.geom_centroid)) < 0.0002
        )
      GROUP BY d.city_code, lower(trim(d.street_name_he))
    ),
    targets AS (
      SELECT d.daycare_id, ks.avg_lat, ks.avg_lng
      FROM public.daycares d
      JOIN public.cities c ON c.city_code = d.city_code
      JOIN known_streets ks
        ON ks.city_code = d.city_code
       AND ks.st_norm = lower(trim(d.street_name_he))
      WHERE d.geom IS NOT NULL
        AND c.geom_centroid IS NOT NULL
        AND ABS(ST_Y(d.geom) - ST_Y(c.geom_centroid)) < 0.0002
        AND ABS(ST_X(d.geom) - ST_X(c.geom_centroid)) < 0.0002
    )
    UPDATE public.daycares d
    SET geom = ST_SetSRID(ST_MakePoint(t.avg_lng, t.avg_lat), 4326),
        is_location_approximated = TRUE,
        updated_at = CURRENT_DATE
    FROM targets t
    WHERE d.daycare_id = t.daycare_id
  `);

  // 4. סימון מדויק של כל מוסד שנותר על צנטרואיד העיר כ-is_location_approximated = TRUE
  const markRes = await client.query(`
    UPDATE public.daycares d
    SET is_location_approximated = TRUE
    FROM public.cities c
    WHERE d.city_code = c.city_code
      AND d.geom IS NOT NULL
      AND c.geom_centroid IS NOT NULL
      AND d.is_location_approximated = FALSE
      AND ABS(ST_Y(d.geom) - ST_Y(c.geom_centroid)) < 0.0002
      AND ABS(ST_X(d.geom) - ST_X(c.geom_centroid)) < 0.0002
  `);

  return {
    resetExtremeOutliers: outlierRes.rowCount || 0,
    matchedExactHouse: exactRes.rowCount || 0,
    matchedFromGeocodeCache: cacheRes.rowCount || 0,
    matchedStreetAverage: streetRes.rowCount || 0,
    markedCentroidApproximated: markRes.rowCount || 0,
  };
}
