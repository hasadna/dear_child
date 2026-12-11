import { existsSync, readFileSync } from 'node:fs';
import pg from 'pg';
import { loadConfig } from '../config/env.js';
import {
  backfillCityCentroidsFromDaycares,
  DynamicCityEntry,
  seedBaselineDictionaries,
  syncAllIsraelCitiesFromDataGov,
  syncAllIsraelStreetsFromDataGov,
} from '../db/seed-dictionaries.js';
import { verifyOfficialBenchmarksLive } from './benchmark-verifier.js';
import { reconcileCentroidCoordinatesFromKnownStreets } from './location-reconciler.js';
import { parseCsvRecords } from './csv-utils.js';
import {
  checkDropSafetyThreshold,
  MergedOfficialDaycare,
  resolveAndMergeOfficialDaycares,
  upsertMergedDaycaresToDb,
  validateEtlIntegrity,
} from './entity-resolution-engine.js';
import {
  fetchCsvSafely,
  fetchDataGovDatastoreRecords,
  fetchMoEGetMeonotRecords,
  fetchMoESanctionsRecords,
  fetchTlvGisLayer624Records,
  geocodeMissingAddressesCached,
  GeocodeRequestItem,
  LIVE_SOURCE_URLS,
} from './live-source-fetchers.js';
import {
  CanonicalDaycareCandidate,
  parseLaborDaycareRow,
  parseMoEFinancialSanctionRow,
  parseMoEGetMeonotJsonRecord,
  parseMoELicensedDaycareRow,
  parseMoEMosdotEduRow,
  parseMoESanctionJsonRecord,
  parseOpenBudgetFacilityRow,
  parseProcessedFacilitiesCsvRow,
  parseTlvGisLayer624Feature,
  parseTlvGisLayer925Row,
  parseWelfareFrameRow,
  registerDynamicCities,
  SanctionRecord,
  TlvGis624EnrichmentRecord,
} from './official-sources-parsers.js';
import {
  insertTlvSeedSubmissionsToDb,
  matchAndBuildTlvCommunitySheetSeed,
} from './tlv-sheet-seed.js';

export type EtlSyncMode = 'daily' | 'weekly' | 'monthly' | 'full' | 'manual';

export interface EtlBatchInput {
  facilitiesDatapackageCsv?: string;
  obudgetFacilitiesCsv?: string;
  moeGetMeonotCsv?: string;
  moeGetMeonotJson?: Array<Record<string, unknown>>;
  moeMosdotEduCsv?: string;
  moeMosdotEduRows?: Array<Record<string, string>>;
  moeMirshamSanctionsCsv?: string;
  moeSanctionsJson?: Array<Record<string, unknown>>;
  laborDaycaresCsv?: string;
  laborDaycaresRows?: Array<Record<string, string>>;
  welfareFramesCsv?: string;
  welfareFramesRows?: Array<Record<string, string>>;
  tlvGisLayer925Csv?: string;
  tlvGisLayer624Features?: Array<Record<string, unknown>>;
  tlvCommunitySheetCsv?: string;
}

/**
 * הרצת צינור ה-ETL והאיחוד בזיכרון (ללא תלות בחיבור DB — משמש גם לבדיקות אינטגרציה מהירות)
 */
export function processEtlBatchInMemory(input: EtlBatchInput): {
  mergedDaycares: MergedOfficialDaycare[];
  tlvSeedResult: ReturnType<typeof matchAndBuildTlvCommunitySheetSeed>;
} {
  const candidates: CanonicalDaycareCandidate[] = [];
  const sanctions: SanctionRecord[] = [];
  const tlvGis624Enrichments: TlvGis624EnrichmentRecord[] = [];

  if (input.facilitiesDatapackageCsv) {
    for (const row of parseCsvRecords(input.facilitiesDatapackageCsv)) {
      const parsed = parseProcessedFacilitiesCsvRow(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.obudgetFacilitiesCsv) {
    for (const row of parseCsvRecords(input.obudgetFacilitiesCsv)) {
      const parsed = parseOpenBudgetFacilityRow(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.moeGetMeonotCsv) {
    for (const row of parseCsvRecords(input.moeGetMeonotCsv)) {
      const parsed = parseMoELicensedDaycareRow(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.moeGetMeonotJson) {
    for (const rec of input.moeGetMeonotJson) {
      const parsed = parseMoEGetMeonotJsonRecord(rec);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.laborDaycaresCsv) {
    for (const row of parseCsvRecords(input.laborDaycaresCsv)) {
      const parsed = parseLaborDaycareRow(row);
      if (parsed) candidates.push(parsed);
    }
  }
  if (input.laborDaycaresRows) {
    for (const row of input.laborDaycaresRows) {
      const parsed = parseLaborDaycareRow(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.moeMosdotEduCsv) {
    for (const row of parseCsvRecords(input.moeMosdotEduCsv)) {
      const parsed = parseMoEMosdotEduRow(row);
      if (parsed) candidates.push(parsed);
    }
  }
  if (input.moeMosdotEduRows) {
    for (const row of input.moeMosdotEduRows) {
      const parsed = parseMoEMosdotEduRow(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.welfareFramesCsv) {
    for (const row of parseCsvRecords(input.welfareFramesCsv)) {
      const parsed = parseWelfareFrameRow(row);
      if (parsed) candidates.push(parsed);
    }
  }
  if (input.welfareFramesRows) {
    for (const row of input.welfareFramesRows) {
      const parsed = parseWelfareFrameRow(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.tlvGisLayer925Csv) {
    for (const row of parseCsvRecords(input.tlvGisLayer925Csv)) {
      const parsed = parseTlvGisLayer925Row(row);
      if (parsed) candidates.push(parsed);
    }
  }

  if (input.moeMirshamSanctionsCsv) {
    for (const row of parseCsvRecords(input.moeMirshamSanctionsCsv)) {
      const parsed = parseMoEFinancialSanctionRow(row);
      if (parsed) sanctions.push(parsed);
    }
  }

  if (input.moeSanctionsJson) {
    for (const rec of input.moeSanctionsJson) {
      const parsed = parseMoESanctionJsonRecord(rec);
      if (parsed) sanctions.push(parsed);
    }
  }

  if (input.tlvGisLayer624Features) {
    for (const feat of input.tlvGisLayer624Features) {
      const parsed = parseTlvGisLayer624Feature(feat);
      if (parsed) tlvGis624Enrichments.push(parsed);
    }
  }

  const mergedDaycares = resolveAndMergeOfficialDaycares(
    candidates,
    sanctions,
    tlvGis624Enrichments
  );

  const tlvSeedResult = input.tlvCommunitySheetCsv
    ? matchAndBuildTlvCommunitySheetSeed(
        input.tlvCommunitySheetCsv,
        mergedDaycares
      )
    : {
        matchedSubmissions: [],
        matchedDaycaresCount: 0,
        skippedUnmatchedRowsCount: 0,
      };

  return { mergedDaycares, tlvSeedResult };
}

function readOptionalFile(filePath?: string): string | undefined {
  if (!filePath || !existsSync(filePath)) return undefined;
  return readFileSync(filePath, 'utf8');
}

async function loadExistingCitiesFromDb(
  client: pg.PoolClient
): Promise<DynamicCityEntry[]> {
  const res = await client.query<{
    city_code: number;
    city_name_he: string;
    lat: number | null;
    lng: number | null;
  }>(
    `SELECT city_code, city_name_he,
            ST_Y(geom_centroid) AS lat,
            ST_X(geom_centroid) AS lng
     FROM public.cities`
  );
  return res.rows.map((r) => ({
    cityCode: Number(r.city_code),
    cityNameHe: r.city_name_he,
    lat: r.lat !== null ? Number(r.lat) : null,
    lng: r.lng !== null ? Number(r.lng) : null,
  }));
}

const ETL_ADVISORY_LOCK_KEY = 74829103;

/**
 * נקודת כניסה למשימות ה-K8s CronJob של צינור הנתונים (npm run etl:sync — D-38).
 * תומכת במצבי ריצה: ETL_SYNC_MODE=daily | weekly | monthly | full (ברירת מחדל: full).
 */
async function main() {
  const startedAt = Date.now();
  const config = loadConfig();
  const rawMode = (process.env.ETL_SYNC_MODE || 'full').toLowerCase();
  const syncMode: EtlSyncMode =
    rawMode === 'daily' ||
    rawMode === 'weekly' ||
    rawMode === 'monthly' ||
    rawMode === 'full'
      ? rawMode
      : 'manual';

  console.log(
    `[ETL] Starting Dear Child ETL sync (mode=${syncMode}, schoolYear=${config.activeSchoolYear})...`
  );

  const pool = new pg.Pool({ connectionString: config.databaseEtlUrl });
  const client = await pool.connect();

  const sourceReport: Record<string, unknown> = {};
  const errors: string[] = [];
  let runId: string | null = null;
  let hasAdvisoryLock = false;

  try {
    // נעילת PostgreSQL מבוזרת למניעת ריצות ETL מקבילות שגורמות לכפילויות INSERT
    await client.query(`SELECT pg_advisory_lock($1)`, [ETL_ADVISORY_LOCK_KEY]);
    hasAdvisoryLock = true;

    // רישום פתיחת ריצה ביומן (אם הטבלה כבר קיימת לאחר מיגרציה 007)
    try {
      const runRes = await client.query<{ run_id: string }>(
        `INSERT INTO app_private.etl_sync_runs (sync_mode, status) VALUES ($1, 'running') RETURNING run_id`,
        [syncMode]
      );
      runId = runRes.rows[0]?.run_id || null;
    } catch {
      // מיגרציה 007 טרם רצה — ממשיכים ללא חסימה
    }

    // 1. מילוני בסיס + יישובים מ-data.gov.il (חובה ל-FK של כל 256 הרשויות)
    const dictRes = await seedBaselineDictionaries(client);
    sourceReport.baselineDictionaries = dictRes;

    if (syncMode === 'monthly' || syncMode === 'full' || syncMode === 'manual') {
      try {
        const citiesRes = await syncAllIsraelCitiesFromDataGov(client);
        registerDynamicCities(citiesRes.cities);
        sourceReport.israelCities = {
          synced: citiesRes.syncedCities,
          totalLoaded: citiesRes.cities.length,
        };
        console.log(
          `[ETL] Synced ${citiesRes.cities.length} Israel localities from data.gov.il.`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`israelCities: ${msg}`);
        console.warn('[ETL] Failed syncing data.gov.il cities, using DB cache:', msg);
      }

      if (process.env.ETL_SKIP_STREETS !== 'true') {
        try {
          const streetsRes = await syncAllIsraelStreetsFromDataGov(client);
          sourceReport.israelStreets = streetsRes;
          console.log(
            `[ETL] Synced ${streetsRes.syncedStreets} Israel streets from data.gov.il.`
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          errors.push(`israelStreets: ${msg}`);
          console.warn('[ETL] Failed syncing data.gov.il streets:', msg);
        }
      }
    }

    const dbCities = await loadExistingCitiesFromDb(client);
    registerDynamicCities(dbCities);

    if (syncMode === 'monthly') {
      const summary = {
        syncMode,
        durationMs: Date.now() - startedAt,
        sourceReport,
        errors,
      };
      if (runId) {
        await client.query(
          `UPDATE app_private.etl_sync_runs SET finished_at = NOW(), status = $2, summary = $3::JSONB WHERE run_id = $1`,
          [runId, errors.length === 0 ? 'succeeded' : 'partial', JSON.stringify(summary)]
        );
      }
      console.log('[ETL] Monthly dictionaries sync finished:', JSON.stringify(summary));
      return;
    }

    // 2. איסוף מקורות (קובץ מקומי אם הועבר ב-env, אחרת שאיבה חיה עם Circuit Breaker)
    const batchInput: EtlBatchInput = {
      facilitiesDatapackageCsv: readOptionalFile(
        process.env.ETL_FACILITIES_CSV_PATH
      ),
      obudgetFacilitiesCsv: readOptionalFile(process.env.ETL_OBUDGET_CSV_PATH),
      moeGetMeonotCsv: readOptionalFile(process.env.ETL_MOE_GETMEONOT_CSV_PATH),
      moeMosdotEduCsv: readOptionalFile(process.env.ETL_MOE_MOSDOT_CSV_PATH),
      moeMirshamSanctionsCsv: readOptionalFile(
        process.env.ETL_MOE_MIRSHAM_CSV_PATH
      ),
      laborDaycaresCsv: readOptionalFile(process.env.ETL_LABOR_CSV_PATH),
      welfareFramesCsv: readOptionalFile(process.env.ETL_WELFARE_CSV_PATH),
      tlvGisLayer925Csv: readOptionalFile(process.env.ETL_TLV_GIS_925_CSV_PATH),
      tlvCommunitySheetCsv: readOptionalFile(
        process.env.ETL_TLV_COMMUNITY_SHEET_CSV_PATH
      ),
    };

    const runDailySources =
      syncMode === 'daily' || syncMode === 'full' || syncMode === 'manual';
    const runWeeklySources =
      syncMode === 'weekly' || syncMode === 'full' || syncMode === 'manual';

    if (runDailySources) {
      if (
        !batchInput.facilitiesDatapackageCsv &&
        config.externalFacilitiesCsvUrl.startsWith('http')
      ) {
        const res = await fetchCsvSafely(config.externalFacilitiesCsvUrl);
        sourceReport.externalProcessedCsv = {
          ok: res.ok,
          durationMs: res.durationMs,
          error: res.error,
        };
        if (res.ok) batchInput.facilitiesDatapackageCsv = res.data;
        else if (res.error) errors.push(`externalProcessedCsv: ${res.error}`);
      }

      if (
        !batchInput.obudgetFacilitiesCsv &&
        config.obudgetFacilitiesUrl.startsWith('http')
      ) {
        const res = await fetchCsvSafely(config.obudgetFacilitiesUrl);
        sourceReport.obudgetFacilities = {
          ok: res.ok,
          durationMs: res.durationMs,
          bytes: res.data?.length || 0,
          error: res.error,
        };
        if (res.ok) batchInput.obudgetFacilitiesCsv = res.data;
        else if (res.error) errors.push(`obudgetFacilities: ${res.error}`);
      }
    }

    if (runWeeklySources) {
      const [meonotRes, sanctionsRes, mosdotRes, laborRes, welfareRes, tlv624Res] =
        await Promise.all([
          batchInput.moeGetMeonotCsv
            ? Promise.resolve(null)
            : fetchMoEGetMeonotRecords(config.activeSchoolYear),
          batchInput.moeMirshamSanctionsCsv
            ? Promise.resolve(null)
            : fetchMoESanctionsRecords(),
          batchInput.moeMosdotEduCsv
            ? Promise.resolve(null)
            : fetchDataGovDatastoreRecords(
                LIVE_SOURCE_URLS.dataGovResourceIds.mosdotEdu,
                { filters: { TEUR_STATUS: 'פעיל' }, pageSize: 5000, maxRecords: 40000 }
              ),
          batchInput.laborDaycaresCsv
            ? Promise.resolve(null)
            : fetchDataGovDatastoreRecords(
                LIVE_SOURCE_URLS.dataGovResourceIds.laborDaycares,
                { pageSize: 5000, maxRecords: 20000 }
              ),
          batchInput.welfareFramesCsv
            ? Promise.resolve(null)
            : fetchDataGovDatastoreRecords(
                LIVE_SOURCE_URLS.dataGovResourceIds.welfareFrames,
                { filters: { Status_des: 'פעילה' }, pageSize: 5000, maxRecords: 15000 }
              ),
          fetchTlvGisLayer624Records(),
        ]);

      if (meonotRes) {
        sourceReport.moeGetMeonot = {
          ok: meonotRes.ok,
          count: meonotRes.data?.length || 0,
          durationMs: meonotRes.durationMs,
          error: meonotRes.error,
        };
        if (meonotRes.ok) batchInput.moeGetMeonotJson = meonotRes.data;
        else if (meonotRes.error) errors.push(`moeGetMeonot: ${meonotRes.error}`);
      }

      if (sanctionsRes) {
        sourceReport.moeSanctions = {
          ok: sanctionsRes.ok,
          count: sanctionsRes.data?.length || 0,
          usedFallback: Boolean(sanctionsRes.usedFallback),
          durationMs: sanctionsRes.durationMs,
          error: sanctionsRes.error,
        };
        if (sanctionsRes.ok) batchInput.moeSanctionsJson = sanctionsRes.data;
        else if (sanctionsRes.error) errors.push(`moeSanctions: ${sanctionsRes.error}`);
      }

      if (tlv624Res) {
        sourceReport.tlvGisLayer624 = {
          ok: tlv624Res.ok,
          count: tlv624Res.data?.length || 0,
          usedFallback: Boolean(tlv624Res.usedFallback),
          durationMs: tlv624Res.durationMs,
          error: tlv624Res.error,
        };
        if (tlv624Res.ok) batchInput.tlvGisLayer624Features = tlv624Res.data;
        else if (tlv624Res.error) errors.push(`tlvGisLayer624: ${tlv624Res.error}`);
      }

      if (mosdotRes) {
        sourceReport.dataGovMosdotEdu = {
          ok: mosdotRes.ok,
          count: mosdotRes.data?.length || 0,
          durationMs: mosdotRes.durationMs,
          error: mosdotRes.error,
        };
        if (mosdotRes.ok) batchInput.moeMosdotEduRows = mosdotRes.data;
        else if (mosdotRes.error) errors.push(`dataGovMosdotEdu: ${mosdotRes.error}`);
      }

      if (laborRes) {
        sourceReport.dataGovLaborDaycares = {
          ok: laborRes.ok,
          count: laborRes.data?.length || 0,
          durationMs: laborRes.durationMs,
          error: laborRes.error,
        };
        if (laborRes.ok) batchInput.laborDaycaresRows = laborRes.data;
        else if (laborRes.error) errors.push(`dataGovLaborDaycares: ${laborRes.error}`);
      }

      if (welfareRes) {
        sourceReport.dataGovWelfareFrames = {
          ok: welfareRes.ok,
          count: welfareRes.data?.length || 0,
          durationMs: welfareRes.durationMs,
          error: welfareRes.error,
        };
        if (welfareRes.ok) batchInput.welfareFramesRows = welfareRes.data;
        else if (welfareRes.error) errors.push(`dataGovWelfareFrames: ${welfareRes.error}`);
      }
    }

    // 3. פענוח ואיחוד ישויות 3-שכבתי בזיכרון
    const { mergedDaycares, tlvSeedResult } = processEtlBatchInMemory(batchInput);
    const sanctionsMatched = mergedDaycares.filter((d) => d.hasOfficialSanction).length;
    console.log(
      `[ETL] Resolved ${mergedDaycares.length} canonical official daycares (${sanctionsMatched} with official sanctions) and ${tlvSeedResult.matchedSubmissions.length} intersecting TLV sheet rows.`
    );

    // 4. גיאוקודינג משלים ב-0 ₪ (Nominatim + מטמון DB) לרשומות חסרות קואורדינטות מדויקות או סנטרואיד יישוב
    const skipGeocoding = process.env.ETL_SKIP_GEOCODING === 'true';
    const maxGeocode = skipGeocoding
      ? 0
      : Number(process.env.ETL_MAX_GEOCODE_PER_RUN ?? 200);
    if (maxGeocode > 0) {
      const geoRequests: GeocodeRequestItem[] = [];
      for (const d of mergedDaycares) {
        if (d.needsGeocoding && d.streetNameHe) {
          const key = `${d.cityCode}:${d.streetNameHe}:${d.houseNumberPublic || ''}`;
          geoRequests.push({
            addressKey: key,
            cityCode: d.cityCode,
            queryText: `${d.streetNameHe}${d.houseNumberPublic ? ` ${d.houseNumberPublic}` : ''}, ${d.cityNameHe}, ישראל`,
            cityName: d.cityNameHe,
          });
        } else if (!d.lat || !d.lng) {
          geoRequests.push({
            addressKey: `city:${d.cityCode}`,
            cityCode: d.cityCode,
            queryText: `${d.cityNameHe}, ישראל`,
            cityName: d.cityNameHe,
          });
        }
      }
      if (geoRequests.length > 0) {
        const geoRes = await geocodeMissingAddressesCached(client, geoRequests, {
          maxLiveLookupsPerRun: maxGeocode,
        });
        for (const d of mergedDaycares) {
          if (d.needsGeocoding && d.streetNameHe) {
            const key = `${d.cityCode}:${d.streetNameHe}:${d.houseNumberPublic || ''}`;
            const hit = geoRes.resolved.get(key);
            if (hit) {
              d.lat = hit.lat;
              d.lng = hit.lng;
              d.isLocationApproximated = false;
              d.needsGeocoding = false;
            }
          }
          if (!d.lat || !d.lng) {
            const cityHit = geoRes.resolved.get(`city:${d.cityCode}`);
            if (cityHit) {
              d.lat = cityHit.lat;
              d.lng = cityHit.lng;
              d.isLocationApproximated = true;
            }
          }
        }
        sourceReport.geocoding = {
          pendingMissingCoords: geoRequests.length,
          cacheHits: geoRes.cacheHits,
          liveLookups: geoRes.liveLookups,
          liveHits: geoRes.liveHits,
        };
      }
    }

    // 4b. ולידציית אינטגריטי אוטומטית על הנתונים המאוחדים לפני הכתיבה ל-DB
    const integrityAudit = validateEtlIntegrity(mergedDaycares);
    sourceReport.integrityAudit = integrityAudit;
    if (!integrityAudit.ok) {
      console.warn(
        `[ETL] Data integrity warnings detected: ${integrityAudit.violations.join(', ')}`
      );
    }

    if (process.env.ETL_DRY_RUN === 'true') {
      console.log('[ETL] Dry run completed without database write.');
      return;
    }

    // 5. בדיקת Safety Threshold לפני כתיבה
    const prevActiveRes = await client.query<{ cnt: string }>(
      `SELECT COUNT(*)::TEXT AS cnt FROM public.daycares WHERE is_official_source = TRUE AND is_active_in_registry = TRUE`
    );
    const previousActiveCount = Number(prevActiveRes.rows[0]?.cnt || 0);
    const safety = checkDropSafetyThreshold(
      previousActiveCount,
      mergedDaycares.length
    );
    sourceReport.safetyThreshold = {
      previousActiveCount,
      incomingCount: mergedDaycares.length,
      ...safety,
    };

    // 6. כתיבה טרנזקציונית ל-PostgreSQL (Upsert בלבד — ללא מחיקה פיזית לעולם)
    await client.query('BEGIN');
    const dbRes = await upsertMergedDaycaresToDb(client, mergedDaycares);
    const seedInserted = await insertTlvSeedSubmissionsToDb(
      client,
      tlvSeedResult.matchedSubmissions
    );

    // כיבוי רך (Soft Deactivate) רק בסנכרון מלא ללא שגיאות ובתוך סף הבטיחות (<=30% ירידה)
    let softDeactivated = 0;
    if (
      syncMode === 'full' &&
      errors.length === 0 &&
      safety.safeToDeactivate &&
      mergedDaycares.length > 0
    ) {
      const seenIds = mergedDaycares
        .map((d) => d.daycareId)
        .filter((id): id is string => Boolean(id));
      if (seenIds.length > 0) {
        const deactRes = await client.query(
          `
          UPDATE public.daycares
          SET is_active_in_registry = FALSE, updated_at = CURRENT_DATE
          WHERE is_official_source = TRUE
            AND is_active_in_registry = TRUE
            AND NOT (daycare_id = ANY($1::UUID[]))
          `,
          [seenIds]
        );
        softDeactivated = deactRes.rowCount || 0;
      }
    }

    await client.query('COMMIT');

    // השלמת סנטרואיד יישוב אמיתי ב-public.cities מתוך המסגרות שנטענו (מבטל fallback לת"א ליישובים חדשים)
    try {
      const updatedCentroids = await backfillCityCentroidsFromDaycares(client);
      sourceReport.backfilledCityCentroids = updatedCentroids;
    } catch (err) {
      console.warn(
        '[ETL] Failed backfilling city centroids:',
        err instanceof Error ? err.message : String(err)
      );
    }

    // פיזור מוסדות שנתקעו על צנטרואיד עיר לרחובות/בתים ממופים + סימון is_location_approximated מדויק (0 בקשות רשת)
    try {
      const reconcileSummary = await reconcileCentroidCoordinatesFromKnownStreets(
        client
      );
      sourceReport.locationReconcile = reconcileSummary;
      console.log(
        `[ETL][Locations] Reconciled coordinates: exactHouse=${reconcileSummary.matchedExactHouse}, fromCache=${reconcileSummary.matchedFromGeocodeCache}, streetAvg=${reconcileSummary.matchedStreetAverage}, markedApprox=${reconcileSummary.markedCentroidApproximated}`
      );
    } catch (err) {
      console.warn(
        '[ETL][Locations] Failed reconciling centroid coordinates:',
        err instanceof Error ? err.message : String(err)
      );
    }

    // אימות אוטומטי של תעריפי מעון סמל המפוקחים (G-06) — Circuit Breaker, לא מפיל את ה-ETL
    let benchmarkVerification = null;
    try {
      benchmarkVerification = await verifyOfficialBenchmarksLive();
      if (benchmarkVerification.needs_attention) {
        console.warn(
          `[ETL][Benchmarks] Attention needed (${benchmarkVerification.status}): ${benchmarkVerification.message_he}`
        );
      } else {
        console.log(
          `[ETL][Benchmarks] OK (${benchmarkVerification.status}): ${benchmarkVerification.message_he}`
        );
      }
    } catch (err) {
      console.warn(
        '[ETL][Benchmarks] Verification skipped due to error:',
        err instanceof Error ? err.message : String(err)
      );
    }

    const summary = {
      syncMode,
      durationMs: Date.now() - startedAt,
      mergedDaycares: mergedDaycares.length,
      sanctionsMatched,
      upsertedDaycares: dbRes.upsertedDaycares,
      upsertedSourceLinks: dbRes.upsertedSourceLinks,
      softDeactivated,
      tlvSeedInserted: seedInserted,
      benchmarkVerification,
      sourceReport,
      errors,
    };

    if (runId) {
      await client.query(
        `UPDATE app_private.etl_sync_runs SET finished_at = NOW(), status = $2, summary = $3::JSONB WHERE run_id = $1`,
        [runId, errors.length === 0 ? 'succeeded' : 'partial', JSON.stringify(summary)]
      );
    }

    console.log(
      `[ETL] Sync committed in ${summary.durationMs}ms: ${dbRes.upsertedDaycares} daycares, ${dbRes.upsertedSourceLinks} provenance links, ${sanctionsMatched} sanctions, ${seedInserted} TLV seed rows.`
    );
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors if not in transaction
    }
    if (runId) {
      try {
        await client.query(
          `UPDATE app_private.etl_sync_runs SET finished_at = NOW(), status = 'failed', summary = $2::JSONB WHERE run_id = $1`,
          [
            runId,
            JSON.stringify({
              error: err instanceof Error ? err.message : String(err),
              sourceReport,
              errors,
            }),
          ]
        );
      } catch {
        // ignore audit log write error
      }
    }
    throw err;
  } finally {
    if (hasAdvisoryLock) {
      try {
        await client.query(`SELECT pg_advisory_unlock($1)`, [
          ETL_ADVISORY_LOCK_KEY,
        ]);
      } catch {
        // ignore unlock error on closed connection
      }
    }
    client.release();
    await pool.end();
  }
}

if (
  process.argv[1] &&
  (process.argv[1].endsWith('run-sync.js') ||
    process.argv[1].endsWith('run-sync.ts'))
) {
  main().catch((err) => {
    console.error('[ETL] Sync failed:', err);
    process.exit(1);
  });
}
