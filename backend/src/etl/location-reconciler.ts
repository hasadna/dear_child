import pg from 'pg';

export interface LocationReconcileSummary {
  matchedExactHouse: number;
  matchedFromGeocodeCache: number;
  matchedStreetAverage: number;
  markedCentroidApproximated: number;
}

/**
 * שלב טיוב קואורדינטות פנימי (0 בקשות רשת, רץ בתוך שניות בסוף ה-ETL או ידנית):
 * 1) מעתיק קואורדינטות מדויקות ממוסדות שכבר מופו באותו city_code + street + house_number.
 * 2) משלים כתובות מתוך public.geocode_cache הקיים (כתובות שפוענחו בעבר).
 * 3) מפזר מוסדות שנתקעו על צנטרואיד עיר (כגון mol_daycare) למרכז הרחוב האמיתי שלהם מתוך גנים ממופים באותו רחוב.
 * 4) מסמן במפורש is_location_approximated = TRUE לכל מוסד שנותר על צנטרואיד העיר.
 */
export async function reconcileCentroidCoordinatesFromKnownStreets(
  client: Pick<pg.Client, 'query'>
): Promise<LocationReconcileSummary> {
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
      SELECT d.daycare_id, gc.lat, gc.lng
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
    )
    UPDATE public.daycares d
    SET geom = ST_SetSRID(ST_MakePoint(t.lng, t.lat), 4326),
        is_location_approximated = FALSE,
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
    matchedExactHouse: exactRes.rowCount || 0,
    matchedFromGeocodeCache: cacheRes.rowCount || 0,
    matchedStreetAverage: streetRes.rowCount || 0,
    markedCentroidApproximated: markRes.rowCount || 0,
  };
}
