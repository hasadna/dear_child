import pg from 'pg';
import { loadConfig } from '../config/env.js';
import {
  geocodeMissingAddressesCached,
  GeocodeRequestItem,
} from './live-source-fetchers.js';
import {
  reconcileCentroidCoordinatesFromKnownStreets,
  rejectOutOfCityGeocodes,
} from './location-reconciler.js';
import {
  geocodeWithVariantsCached,
  VARIANT_PROVIDER_HOUSE,
  VARIANT_PROVIDER_STREET,
  VariantGeocodeRequest,
} from './geocode-variants-runner.js';

interface PendingAddressRow {
  city_code: number;
  city_name_he: string;
  street_name_he: string;
  house_number_public: string | null;
  daycares_cnt: number;
}

interface FailedAddressRow extends PendingAddressRow {
  address_key: string;
  previous_query: string | null;
  city_lat: number | null;
  city_lng: number | null;
}

/**
 * משימת Geocoding Backfill חד-פעמית (Resumable + שומרת לצמיתות ב-public.geocode_cache):
 * 1) מריצה קודם הצלבה פנימית (0 בקשות רשת) כדי לצמצם משמעותית את מספר הכתובות שדורשות Nominatim.
 * 2) שולפת את כל הכתובות הייחודיות שנותרו עם is_location_approximated = TRUE ועדיין לא במטמון,
 *    בעדיפות לערים הגדולות/צפופות הצנטרואיד קודם (תל אביב, פ״ת, ראשל״צ, חולון, נתניה...).
 * 3) מפענחת באצוות של 50 כתובות תוך עמידה קשיחה ב-Rate Limit של Nominatim (1.15 שניות לבקשה),
 *    שומרת כל תוצאה לצמיתות ב-public.geocode_cache ומעדכנת מיד את public.daycares.geom.
 *
 * משתני סביבה:
 * - GEOCODE_BACKFILL_LIMIT: מקסימום כתובות לריצה (ברירת מחדל: 0 = ללא הגבלה, עד השלמת כל הכתובות).
 * - GEOCODE_BACKFILL_CITY_CODE: אופציונלי — מיקוד בעיר אחת (למשל 5000 לתל אביב).
 * - GEOCODE_BACKFILL_CHUNK: גודל אצווה לעדכון שוטף ב-DB (ברירת מחדל: 50).
 * - GEOCODE_BACKFILL_RETRY_FAILED: "0" כדי לדלג על שלב 4 (ניסיון חוזר לכתובות שנכשלו). ברירת מחדל: פעיל.
 *
 * 4) ניסיון חוזר לכתובות שנכשלו בעבר (found = FALSE) עם וריאציות שאילתה משופרות:
 *    היפוך שם ("למדן יצחק" → "יצחק למדן"), הרחבת קיצורים ("שד"/"סמ"/"רח"/"שכ"), הסרת גרשיים,
 *    ניקוי מספר בית ("13/2" → "13", "28 א" → "28") ו-fallback לרמת רחוב (מסומן כמיקום משוער).
 *    כל כתובת מנוסה בשיטה זו פעם אחת בלבד (provider = nominatim_v2*), כך שהמשימה ניתנת להמשך.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const connStr = config.databaseEtlUrl || process.env.DATABASE_URL;
  if (!connStr) {
    console.error('[GeocodeBackfill] DATABASE_URL / DATABASE_ETL_URL is required.');
    process.exit(1);
  }

  const maxLimit = Number(process.env.GEOCODE_BACKFILL_LIMIT ?? 0);
  const onlyCityCode = process.env.GEOCODE_BACKFILL_CITY_CODE
    ? Number(process.env.GEOCODE_BACKFILL_CITY_CODE)
    : null;
  const chunkSize = Math.max(
    10,
    Math.min(200, Number(process.env.GEOCODE_BACKFILL_CHUNK ?? 50))
  );

  const pool = new pg.Pool({ connectionString: connStr });
  const client = await pool.connect();

  try {
    // 0. ביטול תוצאות גיאוקודינג קודמות שנפלו בישוב אחר (ינוסו שוב בשלב הניסיון החוזר עם אימות שם הישוב)
    const outOfCity = await rejectOutOfCityGeocodes(client);
    console.log('[GeocodeBackfill] Out-of-city geocodes rejected:', JSON.stringify(outOfCity));

    // 1. הצלבה פנימית ראשונית (0 בקשות רשת)
    const preReconcile = await reconcileCentroidCoordinatesFromKnownStreets(client);
    console.log('[GeocodeBackfill] Pre-reconcile summary:', JSON.stringify(preReconcile));

    // 2. שליפת כתובות ייחודיות שנותרו על צנטרואיד או מיקום משוער ועדיין לא קיימות ב-geocode_cache
    const params: unknown[] = [];
    let cityFilterSql = '';
    if (onlyCityCode !== null && Number.isFinite(onlyCityCode)) {
      params.push(onlyCityCode);
      cityFilterSql = `AND d.city_code = $${params.length}`;
    }

    let limitSql = '';
    if (Number.isFinite(maxLimit) && maxLimit > 0) {
      params.push(maxLimit);
      limitSql = `LIMIT $${params.length}`;
    }

    const pendingRes = await client.query<PendingAddressRow>(
      `
      WITH city_pile_counts AS (
        SELECT city_code, COUNT(*)::INT AS city_approx_cnt
        FROM public.daycares
        WHERE is_location_approximated = TRUE
          AND is_active_in_registry = TRUE
        GROUP BY city_code
      )
      SELECT
        d.city_code,
        MAX(d.city_name_he) AS city_name_he,
        trim(d.street_name_he) AS street_name_he,
        COALESCE(trim(d.house_number_public), '') AS house_number_public,
        COUNT(*)::INT AS daycares_cnt
      FROM public.daycares d
      JOIN city_pile_counts cpc ON cpc.city_code = d.city_code
      LEFT JOIN public.geocode_cache gc
        ON gc.address_key = (
          d.city_code::TEXT || ':' || trim(d.street_name_he) || ':' || COALESCE(trim(d.house_number_public), '')
        )
      WHERE d.is_active_in_registry = TRUE
        AND d.is_location_approximated = TRUE
        AND d.street_name_he IS NOT NULL
        AND length(trim(d.street_name_he)) > 1
        AND replace(trim(d.street_name_he), ' ', '') <> replace(trim(d.city_name_he), ' ', '')
        AND gc.address_key IS NULL
        ${cityFilterSql}
      GROUP BY d.city_code, trim(d.street_name_he), COALESCE(trim(d.house_number_public), ''), cpc.city_approx_cnt
      ORDER BY cpc.city_approx_cnt DESC, COUNT(*) DESC, d.city_code ASC
      ${limitSql}
      `,
      params
    );

    const rows = pendingRes.rows;
    console.log(
      `[GeocodeBackfill] Found ${rows.length} unique uncached addresses to geocode (chunk=${chunkSize}, rate-limit=1.15s/req).`
    );

    let totalResolved = 0;
    let totalUpdatedDaycares = 0;
    let totalLookups = 0;

    for (let offset = 0; offset < rows.length; offset += chunkSize) {
      const slice = rows.slice(offset, offset + chunkSize);
      const requests: GeocodeRequestItem[] = slice.map((r) => {
        const house = (r.house_number_public || '').trim();
        const key = `${r.city_code}:${r.street_name_he}:${house}`;
        return {
          addressKey: key,
          cityCode: r.city_code,
          queryText: `${r.street_name_he}${house ? ` ${house}` : ''}, ${r.city_name_he}, ישראל`,
          cityName: r.city_name_he,
        };
      });

      const res = await geocodeMissingAddressesCached(client, requests, {
        maxLiveLookupsPerRun: slice.length,
        delayMs: 1150,
      });

      totalLookups += res.liveLookups;
      totalResolved += res.liveHits + res.cacheHits;

      // עדכון מיידי של כל המוסדות באצווה שפוענחו
      for (const req of requests) {
        const hit = res.resolved.get(req.addressKey);
        if (!hit) continue;
        const [cityCodeStr, streetName, houseNum] = req.addressKey.split(':');
        const upd = await client.query(
          `
          UPDATE public.daycares
          SET geom = ST_SetSRID(ST_MakePoint($1, $2), 4326),
              is_location_approximated = FALSE,
              updated_at = CURRENT_DATE
          WHERE city_code = $3
            AND trim(street_name_he) = $4
            AND COALESCE(trim(house_number_public), '') = $5
            AND is_location_approximated = TRUE
          `,
          [hit.lng, hit.lat, Number(cityCodeStr), streetName, houseNum || '']
        );
        totalUpdatedDaycares += upd.rowCount || 0;
      }

      console.log(
        `[GeocodeBackfill] Progress ${Math.min(offset + chunkSize, rows.length)}/${rows.length} | lookups=${totalLookups} | resolved=${totalResolved} | updatedDaycares=${totalUpdatedDaycares}`
      );
    }

    // 3.5 ניסיון חוזר לכתובות שנכשלו בעבר, עם וריאציות שאילתה משופרות
    let retrySummary: Record<string, number> | null = null;
    if (process.env.GEOCODE_BACKFILL_RETRY_FAILED !== '0') {
      retrySummary = await retryFailedAddressesWithVariants(client, {
        onlyCityCode,
        maxLimit,
        chunkSize,
      });
    }

    // 3. הצלבה פנימית מסיימת (מפזרת גם שכנים באותם רחובות שנוספו עכשיו!)
    const postReconcile = await reconcileCentroidCoordinatesFromKnownStreets(client);
    console.log(
      '[GeocodeBackfill] Completed!',
      JSON.stringify({
        uniqueAddressesProcessed: rows.length,
        outOfCity,
        totalLookups,
        totalResolved,
        totalUpdatedDaycares,
        retrySummary,
        postReconcile,
      })
    );
  } finally {
    client.release();
    await pool.end();
  }
}

async function retryFailedAddressesWithVariants(
  client: pg.PoolClient,
  opts: { onlyCityCode: number | null; maxLimit: number; chunkSize: number }
): Promise<Record<string, number>> {
  const params: unknown[] = [VARIANT_PROVIDER_HOUSE, VARIANT_PROVIDER_STREET];
  let cityFilterSql = '';
  if (opts.onlyCityCode !== null && Number.isFinite(opts.onlyCityCode)) {
    params.push(opts.onlyCityCode);
    cityFilterSql = `AND d.city_code = $${params.length}`;
  }
  let limitSql = '';
  if (Number.isFinite(opts.maxLimit) && opts.maxLimit > 0) {
    params.push(opts.maxLimit);
    limitSql = `LIMIT $${params.length}`;
  }

  const failedRes = await client.query<FailedAddressRow>(
    `
    SELECT
      gc.address_key,
      MAX(gc.query_text) AS previous_query,
      d.city_code,
      MAX(d.city_name_he) AS city_name_he,
      trim(d.street_name_he) AS street_name_he,
      COALESCE(trim(d.house_number_public), '') AS house_number_public,
      COUNT(*)::INT AS daycares_cnt,
      MAX(ST_Y(c.geom_centroid)) AS city_lat,
      MAX(ST_X(c.geom_centroid)) AS city_lng
    FROM public.daycares d
    JOIN public.geocode_cache gc
      ON gc.address_key = (
        d.city_code::TEXT || ':' || trim(d.street_name_he) || ':' || COALESCE(trim(d.house_number_public), '')
      )
    LEFT JOIN public.cities c ON c.city_code = d.city_code
    WHERE d.is_active_in_registry = TRUE
      AND d.is_location_approximated = TRUE
      AND d.street_name_he IS NOT NULL
      AND length(trim(d.street_name_he)) > 1
      AND gc.found = FALSE
      AND COALESCE(gc.provider, '') NOT IN ($1, $2)
      ${cityFilterSql}
    GROUP BY gc.address_key, d.city_code, trim(d.street_name_he), COALESCE(trim(d.house_number_public), '')
    ORDER BY COUNT(*) DESC, d.city_code ASC
    ${limitSql}
    `,
    params
  );

  const rows = failedRes.rows;
  console.log(
    `[GeocodeBackfill] Retry phase: ${rows.length} previously-failed addresses to retry with query variants.`
  );

  let lookups = 0;
  let houseHits = 0;
  let streetHits = 0;
  let updatedDaycares = 0;

  for (let offset = 0; offset < rows.length; offset += opts.chunkSize) {
    const slice = rows.slice(offset, offset + opts.chunkSize);
    const requests: VariantGeocodeRequest[] = slice.map((r) => ({
      addressKey: r.address_key,
      cityCode: r.city_code,
      street: r.street_name_he,
      house: r.house_number_public || '',
      city: r.city_name_he,
      previousQuery: r.previous_query,
      cityCenter:
        r.city_lat !== null && r.city_lng !== null
          ? { lat: Number(r.city_lat), lng: Number(r.city_lng) }
          : null,
    }));

    const res = await geocodeWithVariantsCached(client, requests, { delayMs: 1150 });
    lookups += res.liveLookups;
    houseHits += res.houseHits;
    streetHits += res.streetHits;

    for (const r of slice) {
      const hit = res.resolved.get(r.address_key);
      if (!hit) continue;
      const upd = await client.query(
        `
        UPDATE public.daycares
        SET geom = ST_SetSRID(ST_MakePoint($1, $2), 4326),
            is_location_approximated = $6,
            updated_at = CURRENT_DATE
        WHERE city_code = $3
          AND trim(street_name_he) = $4
          AND COALESCE(trim(house_number_public), '') = $5
          AND is_location_approximated = TRUE
        `,
        [
          hit.lng,
          hit.lat,
          r.city_code,
          r.street_name_he,
          r.house_number_public || '',
          hit.precision === 'street',
        ]
      );
      updatedDaycares += upd.rowCount || 0;
    }

    console.log(
      `[GeocodeBackfill] Retry progress ${Math.min(offset + opts.chunkSize, rows.length)}/${rows.length} | lookups=${lookups} | houseHits=${houseHits} | streetHits=${streetHits} | updatedDaycares=${updatedDaycares}`
    );
  }

  return {
    retriedAddresses: rows.length,
    lookups,
    houseHits,
    streetHits,
    updatedDaycares,
  };
}

void main();
