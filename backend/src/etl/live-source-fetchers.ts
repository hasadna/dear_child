import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { resultMatchesSettlement } from './geocode-query-variants.js';

export const ETL_USER_AGENT =
  'Hasadna-DearChild-ETL/1.0 (+https://github.com/hasadna/dear_child)';

export const LIVE_SOURCE_URLS = {
  obudgetAllFacilitiesCsv:
    'https://next.obudget.org/datapackages/facilities/all/all-facilities.csv',
  dataGovMosdotEduCsv:
    'https://data.gov.il/dataset/55ef9f65-c6af-47c8-8f0f-7ce6990420ad/resource/2055063b-93e8-4d6a-b2c5-c253d18c0cf6/download/mosdot_edu.csv',
  dataGovLaborDaycaresCsv:
    'https://data.gov.il/dataset/f680a42f-b30e-408d-bea0-bc57b3aa9ca3/resource/0f67a263-d9f4-44d4-9816-c96e9dfbc7e5/download/0f67a263-d9f4-44d4-9816-c96e9dfbc7e5.csv',
  dataGovWelfareFramesCsv:
    'https://data.gov.il/dataset/56639c97-30ba-4307-a768-9f4b1655c68a/resource/de069ddf-bcbc-4754-bda0-84873a353f7b/download/misgarot.csv',
  dataGovDatastoreSearchBase:
    'https://data.gov.il/api/3/action/datastore_search',
  dataGovResourceIds: {
    mosdotEdu: '2055063b-93e8-4d6a-b2c5-c253d18c0cf6',
    laborDaycares: '0f67a263-d9f4-44d4-9816-c96e9dfbc7e5',
    welfareFrames: 'de069ddf-bcbc-4754-bda0-84873a353f7b',
  },
  moeGetMeonotApiBase:
    'https://parents.education.gov.il/api/data/meonot/GetMeonot',
  moeSanctionsApiBase:
    'https://parents.education.gov.il/api/data/itzumimCaspiim/GetMeonotWithItzumim',
  tlvGis624ApiUrl:
    'https://gisn.tel-aviv.gov.il/arcgis/rest/services/IView2/MapServer/624/query?where=1%3D1&outFields=*&returnGeometry=false&f=json',
  nominatimSearchBase: 'https://nominatim.openstreetmap.org/search',
} as const;

export interface FetchResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  usedFallback?: boolean;
  durationMs: number;
}

function loadBundledJsonSnapshot(fileName: string): Record<string, unknown> | null {
  const thisDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'data/snapshots', fileName),
    path.resolve(process.cwd(), 'backend/data/snapshots', fileName),
    path.resolve(thisDir, '../../data/snapshots', fileName),
  ];
  for (const candidatePath of candidates) {
    if (existsSync(candidatePath)) {
      try {
        return JSON.parse(readFileSync(candidatePath, 'utf8')) as Record<
          string,
          unknown
        >;
      } catch {
        // continue
      }
    }
  }
  return null;
}

async function fetchWithTimeout(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 45000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': ETL_USER_AGENT,
        Accept: 'application/json, text/csv, */*',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * משיכת קובץ CSV מהרשת עם Circuit Breaker מובנה (לעולם לא מפיל את יתר המקורות)
 */
export async function fetchCsvSafely(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 60000
): Promise<FetchResult<string>> {
  const started = Date.now();
  try {
    const res = await fetchWithTimeout(url, fetchImpl, timeoutMs);
    if (!res.ok) {
      return {
        ok: false,
        error: `HTTP ${res.status} from ${url}`,
        durationMs: Date.now() - started,
      };
    }
    const text = await res.text();
    if (!text.trim()) {
      return {
        ok: false,
        error: `Empty body from ${url}`,
        durationMs: Date.now() - started,
      };
    }
    return { ok: true, data: text, durationMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - started,
    };
  }
}

/**
 * משיכה מדופדפת מ-CKAN Datastore API הרשמי של data.gov.il (עוקף 403 על קישורי download ישירים)
 */
export async function fetchDataGovDatastoreRecords(
  resourceId: string,
  options: {
    filters?: Record<string, string>;
    pageSize?: number;
    maxRecords?: number;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<FetchResult<Array<Record<string, string>>>> {
  const started = Date.now();
  const pageSize = options.pageSize ?? 5000;
  const maxRecords = options.maxRecords ?? 50000;
  const fetchImpl = options.fetchImpl ?? fetch;
  const allRows: Array<Record<string, string>> = [];

  try {
    let offset = 0;
    while (allRows.length < maxRecords) {
      const params = new URLSearchParams({
        resource_id: resourceId,
        limit: String(pageSize),
        offset: String(offset),
      });
      if (options.filters && Object.keys(options.filters).length > 0) {
        params.set('filters', JSON.stringify(options.filters));
      }
      const url = `${LIVE_SOURCE_URLS.dataGovDatastoreSearchBase}?${params.toString()}`;
      const res = await fetchWithTimeout(url, fetchImpl, 45000);
      if (!res.ok) {
        return {
          ok: false,
          error: `data.gov.il datastore_search HTTP ${res.status} (resource=${resourceId}, offset=${offset})`,
          durationMs: Date.now() - started,
        };
      }
      const payload = (await res.json()) as {
        success?: boolean;
        result?: {
          total?: number;
          records?: Array<Record<string, unknown>>;
        };
      };
      const records = payload.result?.records || [];
      for (const rec of records) {
        const stringRow: Record<string, string> = {};
        for (const [k, v] of Object.entries(rec)) {
          stringRow[k] = v === null || v === undefined ? '' : String(v);
        }
        allRows.push(stringRow);
      }
      const total = Number(payload.result?.total ?? allRows.length);
      offset += records.length;
      if (records.length === 0 || allRows.length >= total || records.length < pageSize) {
        break;
      }
    }
    return { ok: true, data: allRows, durationMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - started,
    };
  }
}

/**
 * משיכה מתונה ומדופדפת של מרשם המעונות של משרד החינוך (GetMeonot JSON API — שבועי בלבד)
 */
export async function fetchMoEGetMeonotRecords(
  schoolYear: number,
  fetchImpl: typeof fetch = fetch,
  pageSize = 1000,
  maxPages = 10
): Promise<FetchResult<Array<Record<string, unknown>>>> {
  const started = Date.now();
  const allRecords: Array<Record<string, unknown>> = [];

  try {
    for (let page = 1; page <= maxPages; page++) {
      const url =
        `${LIVE_SOURCE_URLS.moeGetMeonotApiBase}?pageNumber=${page}&pageSize=${pageSize}` +
        `&shnatLimudim=${schoolYear}&codeYishuvMisgeret=&codeRechovMisgeret=&semelMisgeretIrgun=` +
        `&semelMaonKlqalaMehasava=&codeMigzar=&isAscending=true&yishuv=&rechov=&misparBait=&radius=0`;

      const res = await fetchWithTimeout(url, fetchImpl, 30000);
      if (!res.ok) {
        return {
          ok: false,
          error: `GetMeonot HTTP ${res.status} on page ${page}`,
          durationMs: Date.now() - started,
        };
      }
      const payload = (await res.json()) as {
        count?: number;
        list?: Array<Record<string, unknown>>;
      };
      const items = Array.isArray(payload.list) ? payload.list : [];
      allRecords.push(...items);

      const totalCount = Number(payload.count || 0);
      if (items.length === 0 || allRecords.length >= totalCount || items.length < pageSize) {
        break;
      }
    }
    return { ok: true, data: allRecords, durationMs: Date.now() - started };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      durationMs: Date.now() - started,
    };
  }
}

/**
 * משיכה בודדת של מרשם העיצומים הכספיים של משרד החינוך (GetMeonotWithItzumim JSON API)
 * כולל Fallback אוטומטי ל-Snapshot מאומת ללא PII כאשר שרתי gov.il חוסמים IP של קלאסטר ענן מחוץ לישראל.
 */
export async function fetchMoESanctionsRecords(
  fetchImpl: typeof fetch = fetch
): Promise<FetchResult<Array<Record<string, unknown>>>> {
  const started = Date.now();
  let liveError = 'Unknown error';
  try {
    const url = `${LIVE_SOURCE_URLS.moeSanctionsApiBase}?pageNumber=1&pageSize=500`;
    const res = await fetchWithTimeout(url, fetchImpl, 30000);
    if (res.ok) {
      const payload = (await res.json()) as {
        list?: Array<Record<string, unknown>>;
      };
      const liveList = Array.isArray(payload.list) ? payload.list : [];
      if (liveList.length > 0) {
        return {
          ok: true,
          data: liveList,
          durationMs: Date.now() - started,
        };
      }
      liveError = 'GetMeonotWithItzumim returned empty list';
    } else {
      liveError = `GetMeonotWithItzumim HTTP ${res.status}`;
    }
  } catch (err) {
    liveError = err instanceof Error ? err.message : String(err);
  }

  const snapshot = loadBundledJsonSnapshot('moe_sanctions_fallback.json');
  const fallbackList = Array.isArray(snapshot?.list)
    ? (snapshot!.list as Array<Record<string, unknown>>)
    : null;
  if (fallbackList && fallbackList.length > 0) {
    return {
      ok: true,
      data: fallbackList,
      usedFallback: true,
      error: liveError,
      durationMs: Date.now() - started,
    };
  }

  return {
    ok: false,
    error: liveError,
    durationMs: Date.now() - started,
  };
}

/**
 * משיכת שכבה 624 ב-GIS עיריית תל אביב-יפו (מעונות מוכרים לגיל הרך — שדה ממ"ד רשמי וקיבולת)
 * מסננת בזיכרון שמות מנהלות וטלפונים אישיים של משפחתונים ביתיים (Zero-PII — D-23), עם Fallback ל-Snapshot מאומת.
 */
export async function fetchTlvGisLayer624Records(
  fetchImpl: typeof fetch = fetch
): Promise<FetchResult<Array<Record<string, unknown>>>> {
  const started = Date.now();
  let liveError = 'Unknown error';
  try {
    const res = await fetchWithTimeout(
      LIVE_SOURCE_URLS.tlvGis624ApiUrl,
      fetchImpl,
      30000
    );
    if (res.ok) {
      const payload = (await res.json()) as {
        features?: Array<{ attributes?: Record<string, unknown> }>;
      };
      const features = Array.isArray(payload.features) ? payload.features : [];
      if (features.length > 0) {
        const sanitized = features.map((f) => {
          const a = f.attributes || {};
          const typeStr = String(a.type || '');
          const rawPhone = String(a.phone_number || '').trim();
          const isHomeMishpachton = typeStr.includes('משפחתון');
          const isMobile05 = /^05\d/.test(rawPhone.replace(/\D/g, ''));
          return {
            attributes: {
              OBJECTID: a.OBJECTID ?? null,
              UniqueId: a.UniqueId ?? null,
              semel: a.semel ?? null,
              name: a.name ?? '',
              type: typeStr,
              address: a.address ?? '',
              neighborhood: a.neighborhood ?? null,
              phone_number:
                isHomeMishpachton && isMobile05 ? null : rawPhone || null,
              potential_ichlus: a.potential_ichlus ?? null,
              mmd: a.mmd ?? null,
            },
          };
        });
        return {
          ok: true,
          data: sanitized,
          durationMs: Date.now() - started,
        };
      }
      liveError = 'TLV GIS 624 returned empty features';
    } else {
      liveError = `TLV GIS 624 HTTP ${res.status}`;
    }
  } catch (err) {
    liveError = err instanceof Error ? err.message : String(err);
  }

  const snapshot = loadBundledJsonSnapshot('tlv_gis_624_fallback.json');
  const fallbackFeatures = Array.isArray(snapshot?.features)
    ? (snapshot!.features as Array<Record<string, unknown>>)
    : null;
  if (fallbackFeatures && fallbackFeatures.length > 0) {
    return {
      ok: true,
      data: fallbackFeatures,
      usedFallback: true,
      error: liveError,
      durationMs: Date.now() - started,
    };
  }

  return {
    ok: false,
    error: liveError,
    durationMs: Date.now() - started,
  };
}

export interface GeocodeRequestItem {
  addressKey: string;
  cityCode: number;
  queryText: string;
  /** שם הישוב המבוקש — משמש לאימות שהתוצאה לא נמצאת בישוב אחר עם רחוב בשם זהה */
  cityName?: string;
}

export interface GeocodeHit {
  lat: number;
  lng: number;
}

/**
 * גיאוקודינג משלים חינמי (0 ₪) מול OpenStreetMap / Nominatim עם מטמון DB מקומי (public.geocode_cache)
 * שומר בקשיחות על מדיניות Nominatim: <= 1 req/sec, User-Agent מזהה, ומכסת מקסימום לריצה.
 */
export async function geocodeMissingAddressesCached(
  client: pg.PoolClient,
  requests: GeocodeRequestItem[],
  options: {
    maxLiveLookupsPerRun?: number;
    delayMs?: number;
    fetchImpl?: typeof fetch;
  } = {}
): Promise<{
  resolved: Map<string, GeocodeHit>;
  cacheHits: number;
  liveLookups: number;
  liveHits: number;
}> {
  const maxLive = options.maxLiveLookupsPerRun ?? 200;
  const delayMs = options.delayMs ?? 1100;
  const fetchImpl = options.fetchImpl ?? fetch;

  const resolved = new Map<string, GeocodeHit>();
  if (requests.length === 0) {
    return { resolved, cacheHits: 0, liveLookups: 0, liveHits: 0 };
  }

  // דדופליקציה של בקשות זהות באותה ריצה
  const uniqueMap = new Map<string, GeocodeRequestItem>();
  for (const r of requests) {
    if (!uniqueMap.has(r.addressKey)) uniqueMap.set(r.addressKey, r);
  }
  const uniqueKeys = Array.from(uniqueMap.keys());

  // 1. שליפה מרוכזת מהמטמון ב-DB
  const cacheRes = await client.query<{
    address_key: string;
    lat: number | null;
    lng: number | null;
    found: boolean;
  }>(
    `SELECT address_key, lat, lng, found FROM public.geocode_cache WHERE address_key = ANY($1::TEXT[])`,
    [uniqueKeys]
  );

  const cachedKeys = new Set<string>();
  let cacheHits = 0;
  for (const row of cacheRes.rows) {
    cachedKeys.add(row.address_key);
    if (row.found && row.lat !== null && row.lng !== null) {
      resolved.set(row.address_key, { lat: Number(row.lat), lng: Number(row.lng) });
      cacheHits++;
    }
  }

  // 2. השלמה חיה מבוקרת רק לכתובות שטרם נבדקו בעבר
  let liveLookups = 0;
  let liveHits = 0;

  for (const [addressKey, req] of uniqueMap) {
    if (cachedKeys.has(addressKey)) continue;
    if (liveLookups >= maxLive) break;

    if (liveLookups > 0 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
    liveLookups++;

    try {
      const url =
        `${LIVE_SOURCE_URLS.nominatimSearchBase}?format=json&limit=1&addressdetails=1&countrycodes=il&q=` +
        encodeURIComponent(req.queryText);
      const res = await fetchWithTimeout(url, fetchImpl, 10000);
      let lat: number | null = null;
      let lng: number | null = null;
      let found = false;

      if (res.ok) {
        const items = (await res.json()) as Array<{
          lat?: string;
          lon?: string;
          address?: Record<string, string>;
        }>;
        const sameSettlement =
          !req.cityName || resultMatchesSettlement(items[0]?.address, req.cityName) !== false;
        if (items.length > 0 && items[0].lat && items[0].lon && sameSettlement) {
          const parsedLat = Number(items[0].lat);
          const parsedLng = Number(items[0].lon);
          // בדיקת גבולות מדינת ישראל (29.4..33.4, 34.2..35.9)
          if (
            parsedLat >= 29.4 &&
            parsedLat <= 33.4 &&
            parsedLng >= 34.2 &&
            parsedLng <= 35.9
          ) {
            lat = parsedLat;
            lng = parsedLng;
            found = true;
            resolved.set(addressKey, { lat, lng });
            liveHits++;
          }
        }
      }

      await client.query(
        `
        INSERT INTO public.geocode_cache (address_key, city_code, query_text, lat, lng, provider, found, updated_at)
        VALUES ($1, $2, $3, $4, $5, 'nominatim', $6, NOW())
        ON CONFLICT (address_key) DO UPDATE SET
          lat = EXCLUDED.lat,
          lng = EXCLUDED.lng,
          found = EXCLUDED.found,
          updated_at = NOW()
        `,
        [addressKey, req.cityCode, req.queryText, lat, lng, found]
      );
    } catch {
      // לא עוצרים את ה-ETL בגלל שגיאת רשת רגעית ב-Nominatim
    }
  }

  return { resolved, cacheHits, liveLookups, liveHits };
}
