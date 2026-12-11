import pg from 'pg';
import {
  buildGeocodeQueryVariants,
  GeocodeVariantPrecision,
  haversineKm,
  resultMatchesSettlement,
} from './geocode-query-variants.js';
import { ETL_USER_AGENT, LIVE_SOURCE_URLS } from './live-source-fetchers.js';

const NOMINATIM_SEARCH = LIVE_SOURCE_URLS.nominatimSearchBase;
const USER_AGENT = ETL_USER_AGENT;

/** ספק המטמון של ניסיון הוריאציות — מאפשר לדעת שכתובת כבר נוסתה בשיטה המשופרת ולא לנסות שוב. */
export const VARIANT_PROVIDER_HOUSE = 'nominatim_v2';
export const VARIANT_PROVIDER_STREET = 'nominatim_v2_street';

/** סוגי תוצאה של Nominatim שמשמעותם "מצאנו רק את היישוב" — לא שימושי לנו. */
const SETTLEMENT_LEVEL_TYPES = new Set([
  'city',
  'town',
  'village',
  'hamlet',
  'municipality',
  'administrative',
  'county',
  'state',
  'country',
]);

export interface VariantGeocodeRequest {
  addressKey: string;
  cityCode: number;
  street: string;
  house: string;
  city: string;
  /** השאילתה המקורית שכבר נכשלה בעבר (מדלגים עליה כדי לא לבזבז בקשה) */
  previousQuery?: string | null;
  cityCenter?: { lat: number; lng: number } | null;
}

export interface VariantGeocodeHit {
  lat: number;
  lng: number;
  precision: GeocodeVariantPrecision;
  query: string;
}

export interface VariantGeocodeOptions {
  delayMs?: number;
  fetchImpl?: typeof fetch;
  /** מרחק מקסימלי (ק״מ) בין התוצאה לבין מרכז היישוב — מונע התאמה לרחוב בשם זהה בעיר אחרת */
  maxKmFromCity?: number;
  maxVariantsPerAddress?: number;
  sleep?: (ms: number) => Promise<void>;
}

interface NominatimItem {
  lat?: string;
  lon?: string;
  class?: string;
  type?: string;
  addresstype?: string;
  address?: Record<string, string>;
}

/**
 * גיאוקודינג חוזר לכתובות שנכשלו, עם וריאציות שאילתה (היפוך שם, הרחבת קיצורים, הסרת גרשיים,
 * ניקוי מספר בית ו-fallback לרמת רחוב). שומר את התוצאה לצמיתות תחת אותו address_key ב-public.geocode_cache,
 * עם provider = nominatim_v2 / nominatim_v2_street, כך שהמשימה ניתנת להמשך (resumable) ולא חוזרת על עצמה.
 */
export async function geocodeWithVariantsCached(
  client: Pick<pg.PoolClient, 'query'>,
  requests: VariantGeocodeRequest[],
  options: VariantGeocodeOptions = {}
): Promise<{
  resolved: Map<string, VariantGeocodeHit>;
  liveLookups: number;
  houseHits: number;
  streetHits: number;
}> {
  const delayMs = options.delayMs ?? 1150;
  const fetchImpl = options.fetchImpl ?? fetch;
  const maxKm = options.maxKmFromCity ?? 15;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  const resolved = new Map<string, VariantGeocodeHit>();
  let liveLookups = 0;
  let houseHits = 0;
  let streetHits = 0;

  for (const req of requests) {
    const variants = buildGeocodeQueryVariants(req.street, req.house, req.city, {
      alreadyTriedQuery: req.previousQuery ?? null,
      maxVariants: options.maxVariantsPerAddress ?? 6,
    });

    let hit: VariantGeocodeHit | null = null;
    let networkError = false;

    for (const variant of variants) {
      if (liveLookups > 0 && delayMs > 0) await sleep(delayMs);
      liveLookups++;
      try {
        const url = `${NOMINATIM_SEARCH}?format=json&limit=1&addressdetails=1&countrycodes=il&q=${encodeURIComponent(variant.query)}`;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 10000);
        let res: Response;
        try {
          res = await fetchImpl(url, {
            headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'he' },
            signal: controller.signal,
          });
        } finally {
          clearTimeout(timer);
        }
        if (!res.ok) {
          // 429/5xx — לא שומרים "לא נמצא" כדי שהכתובת תנוסה שוב בריצה הבאה
          networkError = true;
          break;
        }
        const items = (await res.json()) as NominatimItem[];
        const top = items[0];
        if (!top?.lat || !top?.lon) continue;
        const lat = Number(top.lat);
        const lng = Number(top.lon);
        if (!(lat >= 29.4 && lat <= 33.4 && lng >= 34.2 && lng <= 35.9)) continue;
        const kind = String(top.addresstype || top.type || '');
        if (top.class === 'boundary' || (top.class === 'place' && SETTLEMENT_LEVEL_TYPES.has(kind))) {
          continue;
        }
        const settlementMatch = resultMatchesSettlement(top.address, req.city);
        if (settlementMatch === false) continue; // רחוב בשם זהה ביישוב אחר
        if (req.cityCenter) {
          const km = haversineKm(lat, lng, req.cityCenter.lat, req.cityCenter.lng);
          if (km < 0.03) continue; // בפועל החזיר את מרכז היישוב
          // כשאין לתוצאה שם יישוב להשוואה — נסמכים על המרחק ממרכז היישוב
          if (settlementMatch === null && km > maxKm) continue;
        }
        hit = { lat, lng, precision: variant.precision, query: variant.query };
        break;
      } catch {
        networkError = true;
        break;
      }
    }

    if (networkError && !hit) continue;

    if (hit) {
      resolved.set(req.addressKey, hit);
      if (hit.precision === 'house') houseHits++;
      else streetHits++;
    }

    await client.query(
      `
      INSERT INTO public.geocode_cache (address_key, city_code, query_text, lat, lng, provider, found, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
      ON CONFLICT (address_key) DO UPDATE SET
        query_text = EXCLUDED.query_text,
        lat = EXCLUDED.lat,
        lng = EXCLUDED.lng,
        provider = EXCLUDED.provider,
        found = EXCLUDED.found,
        updated_at = NOW()
      `,
      [
        req.addressKey,
        req.cityCode,
        hit?.query ?? variants[0]?.query ?? req.previousQuery ?? '',
        hit?.lat ?? null,
        hit?.lng ?? null,
        hit?.precision === 'street' ? VARIANT_PROVIDER_STREET : VARIANT_PROVIDER_HOUSE,
        Boolean(hit),
      ]
    );
  }

  return { resolved, liveLookups, houseHits, streetHits };
}
