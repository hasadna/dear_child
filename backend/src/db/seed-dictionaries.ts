import pg from 'pg';
import { loadConfig } from '../config/env.js';

/**
 * נרמול שם יישוב לחיפוש pg_trgm ולהתאמת רשומות ממשלתיות (D-25, D-26)
 */
export function normalizeCityName(rawName: string): string {
  return rawName
    .replace(/["'״׳()]/g, '')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * נרמול שם רחוב להשלמה אוטומטית מקומית (0 ₪) ולהצלבת כתובות
 */
export function normalizeStreetName(rawName: string): string {
  return rawName
    .replace(/^(רחוב|רח'|רח׳|שדרות|שד'|שד׳|דרך|סמטת|סמ'|כיכר)\s+/g, '')
    .replace(/["'״׳()]/g, '')
    .replace(/[-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface RegulatedBenchmarkSeed {
  schoolYear: number;
  schoolYearLabel: string;
  frameworkTrack: 'symbol_regulated' | 'municipal_tzaharon';
  ageGroup: '0_1' | '1_2' | '2_3' | '3_6';
  socioClusterMin: number;
  socioClusterMax: number;
  monthlyMaxPriceNis: number;
  officialOrderRef: string;
  sourceUrl: string;
}

/**
 * תעריפי המקסימום המפוקחים הרשמיים במעונות סמל ובצהרוני ניצנים (D-12, D-30)
 */
export const BASELINE_REGULATED_BENCHMARKS: RegulatedBenchmarkSeed[] = [
  // תשפ"ה (2025) — מעונות סמל
  {
    schoolYear: 2025,
    schoolYearLabel: 'תשפ"ה (2024–2025)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '0_1',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 3182,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ה',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2025,
    schoolYearLabel: 'תשפ"ה (2024–2025)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '1_2',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2388,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ה',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2025,
    schoolYearLabel: 'תשפ"ה (2024–2025)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '2_3',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2388,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ה',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  // תשפ"ו (2026) — מעונות סמל
  {
    schoolYear: 2026,
    schoolYearLabel: 'תשפ"ו (2025–2026)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '0_1',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 3290,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ו',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2026,
    schoolYearLabel: 'תשפ"ו (2025–2026)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '1_2',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2465,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ו',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2026,
    schoolYearLabel: 'תשפ"ו (2025–2026)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '2_3',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2465,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ו',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  // תשפ"ז (2027) — מעונות סמל וצהרוני ניצנים
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '0_1',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 3355,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ז',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '1_2',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2515,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ז',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '2_3',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2515,
    officialOrderRef: 'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ז',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_labor',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'municipal_tzaharon',
    ageGroup: '3_6',
    socioClusterMin: 1,
    socioClusterMax: 3,
    monthlyMaxPriceNis: 650,
    officialOrderRef: 'מתווה ניצנים לצהרונים בגני ילדים (אשכולות 1–3), משרד החינוך תשפ"ז',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_education',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'municipal_tzaharon',
    ageGroup: '3_6',
    socioClusterMin: 4,
    socioClusterMax: 5,
    monthlyMaxPriceNis: 850,
    officialOrderRef: 'מתווה ניצנים לצהרונים בגני ילדים (אשכולות 4–5), משרד החינוך תשפ"ז',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_education',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'municipal_tzaharon',
    ageGroup: '3_6',
    socioClusterMin: 6,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 1050,
    officialOrderRef: 'מתווה ניצנים לצהרונים בגני ילדים (אשכולות 6–10), משרד החינוך תשפ"ז',
    sourceUrl: 'https://www.gov.il/he/departments/ministry_of_education',
  },
];

export interface CitySeedRecord {
  cityCode: number;
  cityNameHe: string;
  workspaceSlug?: string;
  districtHe: string;
  socioEconomicCluster: number;
  lat: number;
  lng: number;
}

/**
 * מילון בסיס של ערי ישראל המרכזיות (למ"ס) לאתחול מיידי (ומתעדכן במלואו מול data.gov.il)
 */
export const BASELINE_ISRAEL_CITIES: CitySeedRecord[] = [
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', workspaceSlug: 'tlv', districtHe: 'תל אביב', socioEconomicCluster: 8, lat: 32.0853, lng: 34.7818 },
  { cityCode: 3000, cityNameHe: 'ירושלים', workspaceSlug: 'jerusalem', districtHe: 'ירושלים', socioEconomicCluster: 2, lat: 31.7683, lng: 35.2137 },
  { cityCode: 4000, cityNameHe: 'חיפה', workspaceSlug: 'haifa', districtHe: 'חיפה', socioEconomicCluster: 7, lat: 32.7940, lng: 34.9896 },
  { cityCode: 8300, cityNameHe: 'ראשון לציון', workspaceSlug: 'rishon', districtHe: 'המרכז', socioEconomicCluster: 7, lat: 31.9730, lng: 34.7925 },
  { cityCode: 7900, cityNameHe: 'פתח תקווה', workspaceSlug: 'petah-tikva', districtHe: 'המרכז', socioEconomicCluster: 7, lat: 32.0840, lng: 34.8878 },
  { cityCode: 7400, cityNameHe: 'נתניה', workspaceSlug: 'netanya', districtHe: 'המרכז', socioEconomicCluster: 6, lat: 32.3215, lng: 34.8532 },
  { cityCode: 9000, cityNameHe: 'באר שבע', workspaceSlug: 'beer-sheva', districtHe: 'הדרום', socioEconomicCluster: 5, lat: 31.2530, lng: 34.7915 },
  { cityCode: 6100, cityNameHe: 'בני ברק', workspaceSlug: 'bnei-brak', districtHe: 'תל אביב', socioEconomicCluster: 2, lat: 32.0836, lng: 34.8328 },
  { cityCode: 6600, cityNameHe: 'חולון', workspaceSlug: 'holon', districtHe: 'תל אביב', socioEconomicCluster: 7, lat: 32.0158, lng: 34.7874 },
  { cityCode: 8600, cityNameHe: 'רמת גן', workspaceSlug: 'ramat-gan', districtHe: 'תל אביב', socioEconomicCluster: 8, lat: 32.0684, lng: 34.8248 },
  { cityCode: 70, cityNameHe: 'אשדוד', workspaceSlug: 'ashdod', districtHe: 'הדרום', socioEconomicCluster: 5, lat: 31.8044, lng: 34.6553 },
  { cityCode: 8400, cityNameHe: 'רחובות', workspaceSlug: 'rkhobot', districtHe: 'המרכז', socioEconomicCluster: 7, lat: 31.8928, lng: 34.8113 },
  { cityCode: 7100, cityNameHe: 'אשקלון', workspaceSlug: 'ashkelon', districtHe: 'הדרום', socioEconomicCluster: 5, lat: 31.6688, lng: 34.5743 },
  { cityCode: 2610, cityNameHe: 'בית שמש', workspaceSlug: 'beit-shemesh', districtHe: 'ירושלים', socioEconomicCluster: 2, lat: 31.7470, lng: 34.9881 },
  { cityCode: 6900, cityNameHe: 'כפר סבא', workspaceSlug: 'kfar-saba', districtHe: 'המרכז', socioEconomicCluster: 8, lat: 32.1780, lng: 34.9065 },
  { cityCode: 6400, cityNameHe: 'הרצליה', workspaceSlug: 'herzliya', districtHe: 'תל אביב', socioEconomicCluster: 8, lat: 32.1624, lng: 34.8447 },
  { cityCode: 1200, cityNameHe: 'מודיעין-מכבים-רעות', workspaceSlug: 'modiin', districtHe: 'המרכז', socioEconomicCluster: 8, lat: 31.8969, lng: 35.0189 },
  { cityCode: 8700, cityNameHe: 'רעננה', workspaceSlug: 'raanana', districtHe: 'המרכז', socioEconomicCluster: 8, lat: 32.1848, lng: 34.8713 },
  { cityCode: 6300, cityNameHe: 'גבעתיים', workspaceSlug: 'givatayim', districtHe: 'תל אביב', socioEconomicCluster: 9, lat: 32.0717, lng: 34.8124 },
  { cityCode: 6500, cityNameHe: 'חדרה', workspaceSlug: 'hadera', districtHe: 'חיפה', socioEconomicCluster: 6, lat: 32.4340, lng: 34.9197 },
  { cityCode: 7000, cityNameHe: 'לוד', workspaceSlug: 'lod', districtHe: 'המרכז', socioEconomicCluster: 4, lat: 31.9510, lng: 34.8881 },
  { cityCode: 8500, cityNameHe: 'רמלה', workspaceSlug: 'ramla', districtHe: 'המרכז', socioEconomicCluster: 4, lat: 31.9292, lng: 34.8656 },
  { cityCode: 9700, cityNameHe: 'הוד השרון', workspaceSlug: 'hod-hasharon', districtHe: 'המרכז', socioEconomicCluster: 8, lat: 32.1524, lng: 34.8933 },
  { cityCode: 2640, cityNameHe: 'ראש העין', workspaceSlug: 'rosh-haayin', districtHe: 'המרכז', socioEconomicCluster: 7, lat: 32.0958, lng: 34.9566 },
  { cityCode: 7300, cityNameHe: 'נצרת', workspaceSlug: 'nazareth', districtHe: 'הצפון', socioEconomicCluster: 3, lat: 32.6996, lng: 35.3035 },
  { cityCode: 7700, cityNameHe: 'עפולה', workspaceSlug: 'afula', districtHe: 'הצפון', socioEconomicCluster: 5, lat: 32.6078, lng: 35.2897 },
  { cityCode: 2600, cityNameHe: 'אילת', workspaceSlug: 'eilat', districtHe: 'הדרום', socioEconomicCluster: 6, lat: 29.5577, lng: 34.9519 },
];

export async function seedBaselineDictionaries(
  client: pg.PoolClient
): Promise<{ citiesInserted: number; benchmarksInserted: number }> {
  let citiesInserted = 0;
  let benchmarksInserted = 0;

  for (const city of BASELINE_ISRAEL_CITIES) {
    const norm = normalizeCityName(city.cityNameHe);
    const res = await client.query(
      `
      INSERT INTO public.cities (
        city_code, city_name_he, city_name_norm, workspace_slug,
        district_he, socio_economic_cluster, geom_centroid
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        ST_SetSRID(ST_MakePoint($7, $8), 4326)
      )
      ON CONFLICT (city_code) DO UPDATE SET
        city_name_he = EXCLUDED.city_name_he,
        city_name_norm = EXCLUDED.city_name_norm,
        workspace_slug = COALESCE(EXCLUDED.workspace_slug, public.cities.workspace_slug),
        district_he = COALESCE(EXCLUDED.district_he, public.cities.district_he),
        socio_economic_cluster = COALESCE(EXCLUDED.socio_economic_cluster, public.cities.socio_economic_cluster),
        geom_centroid = COALESCE(EXCLUDED.geom_centroid, public.cities.geom_centroid),
        updated_at = CURRENT_DATE
      `,
      [
        city.cityCode,
        city.cityNameHe,
        norm,
        city.workspaceSlug || null,
        city.districtHe,
        city.socioEconomicCluster,
        city.lng,
        city.lat,
      ]
    );
    citiesInserted += res.rowCount || 0;
  }

  for (const b of BASELINE_REGULATED_BENCHMARKS) {
    const res = await client.query(
      `
      INSERT INTO public.regulated_tuition_benchmarks (
        school_year, school_year_label, framework_track, age_group,
        socio_cluster_min, socio_cluster_max, monthly_max_price_nis,
        official_order_ref, source_url
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (school_year, framework_track, age_group, socio_cluster_min, socio_cluster_max)
      DO UPDATE SET
        monthly_max_price_nis = EXCLUDED.monthly_max_price_nis,
        official_order_ref = EXCLUDED.official_order_ref,
        source_url = EXCLUDED.source_url
      `,
      [
        b.schoolYear,
        b.schoolYearLabel,
        b.frameworkTrack,
        b.ageGroup,
        b.socioClusterMin,
        b.socioClusterMax,
        b.monthlyMaxPriceNis,
        b.officialOrderRef,
        b.sourceUrl,
      ]
    );
    benchmarksInserted += res.rowCount || 0;
  }

  return { citiesInserted, benchmarksInserted };
}

export interface DynamicCityEntry {
  cityCode: number;
  cityNameHe: string;
  lat: number | null;
  lng: number | null;
}

const DATA_GOV_ISRAEL_CITIES_RESOURCE_ID =
  '5c78e9fa-c2e2-4771-93ff-7f400a12f7ba';

/**
 * סנכרון מלא של כלל יישובי ישראל (~1,484 יישובים) מ-data.gov.il (רשות האוכלוסין והלמ"ס)
 * מבטיח שכל 256 הרשויות והמועצות האזוריות קיימות ב-public.cities לפני הרצת ה-ETL הארצי.
 */
export async function syncAllIsraelCitiesFromDataGov(
  client: pg.PoolClient,
  fetchImpl: typeof fetch = fetch
): Promise<{ syncedCities: number; cities: DynamicCityEntry[] }> {
  const baselineByCode = new Map(
    BASELINE_ISRAEL_CITIES.map((c) => [c.cityCode, c])
  );
  const url = `https://data.gov.il/api/3/action/datastore_search?resource_id=${DATA_GOV_ISRAEL_CITIES_RESOURCE_ID}&limit=3000`;
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent':
        'Hasadna-DearChild-ETL/1.0 (+https://github.com/hasadna/dear_child)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`data.gov.il cities fetch failed with HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    result?: { records?: Array<Record<string, unknown>> };
  };
  const records = payload.result?.records || [];

  const seenCodes = new Set<number>();
  const seenNames = new Set<string>();
  const cities: DynamicCityEntry[] = [];
  let syncedCities = 0;

  // מוודאים שיישובי הבסיס (עם סנטרואידים מדויקים) תמיד כלולים
  for (const base of BASELINE_ISRAEL_CITIES) {
    seenCodes.add(base.cityCode);
    seenNames.add(base.cityNameHe);
    cities.push({
      cityCode: base.cityCode,
      cityNameHe: base.cityNameHe,
      lat: base.lat,
      lng: base.lng,
    });
  }

  for (const rec of records) {
    const rawCode = Number(String(rec['סמל_ישוב'] ?? '').trim());
    const rawName = String(rec['שם_ישוב'] ?? '').trim();
    if (!Number.isInteger(rawCode) || rawCode <= 0 || !rawName) continue;
    if (rawName === 'לא רשום' || rawName.startsWith('שבט ')) continue;
    if (seenCodes.has(rawCode) || seenNames.has(rawName)) continue;

    seenCodes.add(rawCode);
    seenNames.add(rawName);
    const baseline = baselineByCode.get(rawCode);
    const lat = baseline?.lat ?? null;
    const lng = baseline?.lng ?? null;
    const districtHe = String(rec['שם_נפה'] ?? rec['לשכה'] ?? '').trim() || null;

    const norm = normalizeCityName(rawName);
    const upsertRes = await client.query(
      `
      INSERT INTO public.cities (
        city_code, city_name_he, city_name_norm, district_he, geom_centroid
      ) VALUES (
        $1, $2, $3, $4,
        CASE WHEN $5::DOUBLE PRECISION IS NOT NULL AND $6::DOUBLE PRECISION IS NOT NULL
          THEN ST_SetSRID(ST_MakePoint($5, $6), 4326)
          ELSE NULL
        END
      )
      ON CONFLICT (city_code) DO UPDATE SET
        city_name_norm = EXCLUDED.city_name_norm,
        district_he = COALESCE(EXCLUDED.district_he, public.cities.district_he),
        geom_centroid = COALESCE(public.cities.geom_centroid, EXCLUDED.geom_centroid),
        updated_at = CURRENT_DATE
      `,
      [rawCode, rawName, norm, districtHe, lng, lat]
    );
    syncedCities += upsertRes.rowCount || 0;
    cities.push({ cityCode: rawCode, cityNameHe: rawName, lat, lng });
  }

  return { syncedCities, cities };
}

/**
 * חישוב ועדכון אוטומטי של סנטרואיד יישוב אמיתי (geom_centroid) ב-public.cities
 * מתוך המסגרות בעלות הקואורדינטות המדויקות באותו יישוב — מונע זריקת יישובים למרכז ת"א.
 */
export async function backfillCityCentroidsFromDaycares(
  client: pg.PoolClient
): Promise<number> {
  const res = await client.query(`
    WITH real_city_centers AS (
      SELECT
        city_code,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ST_Y(geom)) AS med_lat,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY ST_X(geom)) AS med_lng
      FROM public.daycares
      WHERE is_active_in_registry = TRUE
        AND is_location_approximated = FALSE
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
      AND (
        c.geom_centroid IS NULL
        OR (
          c.city_code <> 5000
          AND ABS(ST_Y(c.geom_centroid) - 32.0853) < 0.0002
          AND ABS(ST_X(c.geom_centroid) - 34.7818) < 0.0002
        )
      )
  `);
  return res.rowCount || 0;
}

const DATA_GOV_ISRAEL_STREETS_RESOURCE_ID =
  '9ad3862c-8391-4b2f-84a4-2d4c68625f4b';

/**
 * סנכרון מלא של מילון הרחובות הארצי (~63,500 רחובות) מ-data.gov.il (dataset/321) ל-public.streets
 * משתמש ב-UNNEST באצוות (Batches) כך שטעינת כל הרחובות לוקחת שניות בודדות.
 */
export async function syncAllIsraelStreetsFromDataGov(
  client: pg.PoolClient,
  fetchImpl: typeof fetch = fetch
): Promise<{ syncedStreets: number }> {
  const validCitiesRes = await client.query<{ city_code: number }>(
    `SELECT city_code FROM public.cities`
  );
  const validCityCodes = new Set(
    validCitiesRes.rows.map((r) => Number(r.city_code))
  );

  const pageSize = 10000;
  let offset = 0;
  let syncedStreets = 0;

  while (offset < 100000) {
    const url = `https://data.gov.il/api/3/action/datastore_search?resource_id=${DATA_GOV_ISRAEL_STREETS_RESOURCE_ID}&limit=${pageSize}&offset=${offset}`;
    const res = await fetchImpl(url, {
      headers: {
        'User-Agent':
          'Hasadna-DearChild-ETL/1.0 (+https://github.com/hasadna/dear_child)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) {
      throw new Error(`data.gov.il streets fetch failed with HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      result?: { total?: number; records?: Array<Record<string, unknown>> };
    };
    const records = payload.result?.records || [];
    if (records.length === 0) break;

    const cityCodes: number[] = [];
    const streetCodes: number[] = [];
    const streetNames: string[] = [];
    const streetNorms: string[] = [];
    const seenPairs = new Set<string>();

    for (const rec of records) {
      const cityCode = Number(String(rec['סמל_ישוב'] ?? '').trim());
      const streetCode = Number(String(rec['סמל_רחוב'] ?? '').trim());
      const streetName = String(rec['שם_רחוב'] ?? '').trim();
      if (
        !validCityCodes.has(cityCode) ||
        !Number.isInteger(streetCode) ||
        streetCode <= 0 ||
        !streetName
      ) {
        continue;
      }
      const pairKey = `${cityCode}:${streetCode}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      cityCodes.push(cityCode);
      streetCodes.push(streetCode);
      streetNames.push(streetName);
      streetNorms.push(normalizeStreetName(streetName));
    }

    if (cityCodes.length > 0) {
      const insertRes = await client.query(
        `
        INSERT INTO public.streets (city_code, street_code, street_name_he, street_name_norm)
        SELECT * FROM UNNEST($1::INTEGER[], $2::INTEGER[], $3::TEXT[], $4::TEXT[])
        ON CONFLICT (city_code, street_code) DO UPDATE SET
          street_name_he = EXCLUDED.street_name_he,
          street_name_norm = EXCLUDED.street_name_norm
        `,
        [cityCodes, streetCodes, streetNames, streetNorms]
      );
      syncedStreets += insertRes.rowCount || 0;
    }

    const total = Number(payload.result?.total ?? offset + records.length);
    offset += records.length;
    if (offset >= total || records.length < pageSize) break;
  }

  return { syncedStreets };
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('seed-dictionaries.js') ||
    process.argv[1].endsWith('seed-dictionaries.ts'))
) {
  const config = loadConfig();
  const pool = new pg.Pool({ connectionString: config.databaseEtlUrl });
  pool
    .connect()
    .then(async (client) => {
      try {
        const res = await seedBaselineDictionaries(client);
        console.log(
          `[DB Seed] Seeded ${res.citiesInserted} cities and ${res.benchmarksInserted} regulated tuition benchmarks.`
        );
      } finally {
        client.release();
        await pool.end();
      }
    })
    .catch((err) => {
      console.error('[DB Seed] Failed:', err);
      process.exit(1);
    });
}
