import { describe, expect, it } from 'vitest';
import {
  buildGeocodeQueryVariants,
  cleanHouseNumber,
  expandStreetAbbreviations,
  isStreetJustTheCityName,
  normalizeCityForGeocode,
  resultMatchesSettlement,
  reverseTwoWordStreet,
} from '../etl/geocode-query-variants.js';
import {
  geocodeWithVariantsCached,
  VARIANT_PROVIDER_HOUSE,
  VARIANT_PROVIDER_STREET,
} from '../etl/geocode-variants-runner.js';
import { reconcileCentroidCoordinatesFromKnownStreets } from '../etl/location-reconciler.js';

describe('geocode query variants (normalizer)', () => {
  it('cleans house numbers with apartment / entrance / letter suffixes', () => {
    expect(cleanHouseNumber('13/2')).toBe('13');
    expect(cleanHouseNumber('28 א')).toBe('28');
    expect(cleanHouseNumber("22 א'")).toBe('22');
    expect(cleanHouseNumber('12-14')).toBe('12');
    expect(cleanHouseNumber('0')).toBe('');
    expect(cleanHouseNumber('')).toBe('');
    expect(cleanHouseNumber(null)).toBe('');
  });

  it('expands common street prefix abbreviations', () => {
    expect(expandStreetAbbreviations('שד חן')).toBe('שדרות חן');
    expect(expandStreetAbbreviations("שד' ששת הימים")).toBe('שדרות ששת הימים');
    expect(expandStreetAbbreviations('סמ בן יהודה')).toBe('סמטת בן יהודה');
    expect(expandStreetAbbreviations('רח 11')).toBe('רחוב 11');
    expect(expandStreetAbbreviations('שכ גמשה')).toBe('שכונת גמשה');
    // לא נוגעים במילים שרק מתחילות באותן אותיות
    expect(expandStreetAbbreviations('שדה בוקר')).toBe('שדה בוקר');
    expect(expandStreetAbbreviations('סמילנסקי')).toBe('סמילנסקי');
  });

  it('normalizes city names (dash spacing and gershayim)', () => {
    expect(normalizeCityForGeocode('תל אביב - יפו')).toBe('תל אביב-יפו');
    expect(normalizeCityForGeocode('בית"ר עילית')).toBe('ביתר עילית');
  });

  it('reverses only two-word "last first" street names', () => {
    expect(reverseTwoWordStreet('למדן יצחק')).toBe('יצחק למדן');
    expect(reverseTwoWordStreet('שדרות חן')).toBeNull();
    expect(reverseTwoWordStreet('הרצל')).toBeNull();
    expect(reverseTwoWordStreet('בן יהודה גדול')).toBeNull();
    expect(reverseTwoWordStreet('רחוב 11')).toBeNull();
  });

  it('builds ordered variants: house-level first, then street-level fallback', () => {
    const variants = buildGeocodeQueryVariants('למדן יצחק', '18', 'תל אביב - יפו');
    expect(variants[0]).toEqual({ query: 'למדן יצחק 18, תל אביב-יפו, ישראל', precision: 'house' });
    expect(variants[1]).toEqual({ query: 'יצחק למדן 18, תל אביב-יפו, ישראל', precision: 'house' });
    expect(variants.slice(2).every((v) => v.precision === 'street')).toBe(true);
    expect(variants.map((v) => v.query)).toContain('יצחק למדן, תל אביב-יפו, ישראל');
  });

  it('adds an unquoted variant for streets with gershayim and skips the already-failed query', () => {
    const original = 'שז"ר זלמן 46, תל אביב - יפו, ישראל';
    const variants = buildGeocodeQueryVariants('שז"ר זלמן', '46', 'תל אביב - יפו', {
      alreadyTriedQuery: original,
    });
    const queries = variants.map((v) => v.query);
    expect(queries).not.toContain(original);
    expect(queries).toContain('זלמן שז"ר 46, תל אביב-יפו, ישראל');
    expect(queries).toContain('שזר זלמן 46, תל אביב-יפו, ישראל');
    expect(new Set(queries).size).toBe(queries.length);
  });

  it('treats a street-only query as the best precision when no house number exists', () => {
    const variants = buildGeocodeQueryVariants('נחלים', '', 'שמשית');
    expect(variants).toEqual([{ query: 'נחלים, שמשית, ישראל', precision: 'house' }]);
  });

  it('returns no variants for empty street or city', () => {
    expect(buildGeocodeQueryVariants('', '3', 'חיפה')).toEqual([]);
    expect(buildGeocodeQueryVariants('הרצל', '3', '')).toEqual([]);
  });

  it('skips addresses whose "street" is just the settlement name', () => {
    expect(isStreetJustTheCityName('שעב', 'שעב')).toBe(true);
    expect(isStreetJustTheCityName('אום בטין', 'אום בטין')).toBe(true);
    expect(isStreetJustTheCityName('הרצל', 'חיפה')).toBe(false);
    expect(buildGeocodeQueryVariants('שעב', '1', 'שעב')).toEqual([]);
  });

  it('matches the Nominatim result settlement against the requested city', () => {
    expect(resultMatchesSettlement({ city: 'תל אביב-יפו' }, 'תל אביב - יפו')).toBe(true);
    expect(resultMatchesSettlement({ town: 'ביתר עילית' }, 'בית"ר עילית')).toBe(true);
    expect(resultMatchesSettlement({ city: 'קריית אתא' }, 'קרית אתא')).toBe(true);
    expect(resultMatchesSettlement({ city: 'הרצליה' }, 'תל אביב - יפו')).toBe(false);
    expect(resultMatchesSettlement({ city: 'תל אביב-יפו' }, 'ברכה')).toBe(false);
    expect(resultMatchesSettlement({ road: 'הרצל' }, 'חיפה')).toBeNull();
    expect(resultMatchesSettlement(undefined, 'חיפה')).toBeNull();
  });
});

function makeMockClient() {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    query: async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('geocodeWithVariantsCached', () => {
  const tlvCenter = { lat: 32.0853, lng: 34.7818 };

  it('falls through variants until a house-level hit and caches it as nominatim_v2', async () => {
    const client = makeMockClient();
    const seen: string[] = [];
    const fetchImpl = (async (url: string) => {
      const q = decodeURIComponent(String(url).split('q=')[1]);
      seen.push(q);
      if (q.startsWith('יצחק למדן 18')) {
        return jsonResponse([{ lat: '32.1105', lon: '34.8040', class: 'place', type: 'house' }]);
      }
      return jsonResponse([]);
    }) as unknown as typeof fetch;

    const res = await geocodeWithVariantsCached(
      client as never,
      [
        {
          addressKey: '5000:למדן יצחק:18',
          cityCode: 5000,
          street: 'למדן יצחק',
          house: '18',
          city: 'תל אביב - יפו',
          previousQuery: 'למדן יצחק 18, תל אביב - יפו, ישראל',
          cityCenter: tlvCenter,
        },
      ],
      { delayMs: 0, fetchImpl }
    );

    expect(seen[0]).toBe('למדן יצחק 18, תל אביב-יפו, ישראל');
    expect(seen[1]).toBe('יצחק למדן 18, תל אביב-יפו, ישראל');
    expect(res.houseHits).toBe(1);
    expect(res.streetHits).toBe(0);
    expect(res.resolved.get('5000:למדן יצחק:18')).toMatchObject({ lat: 32.1105, lng: 34.804, precision: 'house' });
    const insert = client.calls.find((c) => c.sql.includes('INSERT INTO public.geocode_cache'));
    expect(insert?.params[5]).toBe(VARIANT_PROVIDER_HOUSE);
    expect(insert?.params[6]).toBe(true);
  });

  it('uses a street-level fallback and marks it with the street provider', async () => {
    const client = makeMockClient();
    const fetchImpl = (async (url: string) => {
      const q = decodeURIComponent(String(url).split('q=')[1]);
      if (q === 'צמח השדה, מעלה אדומים, ישראל') {
        return jsonResponse([{ lat: '31.7741', lon: '35.2990', class: 'highway', type: 'residential' }]);
      }
      return jsonResponse([]);
    }) as unknown as typeof fetch;

    const res = await geocodeWithVariantsCached(
      client as never,
      [
        {
          addressKey: '3616:צמח השדה:13/2',
          cityCode: 3616,
          street: 'צמח השדה',
          house: '13/2',
          city: 'מעלה אדומים',
          cityCenter: { lat: 31.7787, lng: 35.301 },
        },
      ],
      { delayMs: 0, fetchImpl }
    );

    expect(res.streetHits).toBe(1);
    expect(res.resolved.get('3616:צמח השדה:13/2')?.precision).toBe('street');
    const insert = client.calls.find((c) => c.sql.includes('INSERT INTO public.geocode_cache'));
    expect(insert?.params[5]).toBe(VARIANT_PROVIDER_STREET);
  });

  it('rejects settlement-level results, far-away matches and the city centroid itself', async () => {
    const client = makeMockClient();
    let call = 0;
    const fetchImpl = (async () => {
      call++;
      if (call === 1) return jsonResponse([{ lat: '32.0853', lon: '34.7818', class: 'place', type: 'city' }]);
      if (call === 2) return jsonResponse([{ lat: '32.7940', lon: '34.9896', class: 'highway', type: 'residential' }]); // חיפה
      if (call === 3) return jsonResponse([{ lat: '32.08531', lon: '34.78181', class: 'highway', type: 'residential' }]);
      return jsonResponse([]);
    }) as unknown as typeof fetch;

    const res = await geocodeWithVariantsCached(
      client as never,
      [
        {
          addressKey: '5000:למדן יצחק:7',
          cityCode: 5000,
          street: 'למדן יצחק',
          house: '7',
          city: 'תל אביב - יפו',
          cityCenter: tlvCenter,
        },
      ],
      { delayMs: 0, fetchImpl }
    );

    expect(res.resolved.size).toBe(0);
    const insert = client.calls.find((c) => c.sql.includes('INSERT INTO public.geocode_cache'));
    // כל הוריאציות נוסו ולא נמצאו — נשמר "לא נמצא" עם provider v2 כדי לא לנסות שוב
    expect(insert?.params[6]).toBe(false);
    expect(insert?.params[5]).toBe(VARIANT_PROVIDER_HOUSE);
  });

  it('rejects a same-named street in a neighbouring city (למדן יצחק → הרצליה)', async () => {
    const client = makeMockClient();
    const fetchImpl = (async () =>
      jsonResponse([
        {
          lat: '32.1193',
          lon: '34.8228',
          class: 'place',
          type: 'house',
          address: { road: 'למדן יצחק', city: 'הרצליה' },
        },
      ])) as unknown as typeof fetch;

    const res = await geocodeWithVariantsCached(
      client as never,
      [
        {
          addressKey: '5000:למדן יצחק:18',
          cityCode: 5000,
          street: 'למדן יצחק',
          house: '18',
          city: 'תל אביב - יפו',
          cityCenter: tlvCenter,
        },
      ],
      { delayMs: 0, fetchImpl }
    );
    // הרצליה רק ~4.5 ק״מ ממרכז ת״א — בדיקת מרחק לבדה לא הייתה תופסת את זה
    expect(res.resolved.size).toBe(0);
  });

  it('does not cache a "not found" result on HTTP errors (rate limit), so the address is retried later', async () => {
    const client = makeMockClient();
    const fetchImpl = (async () => jsonResponse({ error: 'rate limited' }, 429)) as unknown as typeof fetch;

    const res = await geocodeWithVariantsCached(
      client as never,
      [
        {
          addressKey: '5000:מלצט:29',
          cityCode: 5000,
          street: 'מלצט',
          house: '29',
          city: 'תל אביב - יפו',
          cityCenter: tlvCenter,
        },
      ],
      { delayMs: 0, fetchImpl }
    );

    expect(res.resolved.size).toBe(0);
    expect(client.calls.some((c) => c.sql.includes('INSERT INTO public.geocode_cache'))).toBe(false);
  });

  it('respects the rate-limit delay between consecutive Nominatim requests', async () => {
    const client = makeMockClient();
    const sleeps: number[] = [];
    const fetchImpl = (async () => jsonResponse([])) as unknown as typeof fetch;
    const res = await geocodeWithVariantsCached(
      client as never,
      [
        {
          addressKey: '5000:למדן יצחק:18',
          cityCode: 5000,
          street: 'למדן יצחק',
          house: '18',
          city: 'תל אביב - יפו',
          cityCenter: tlvCenter,
        },
      ],
      { delayMs: 1150, fetchImpl, sleep: async (ms) => void sleeps.push(ms) }
    );
    expect(res.liveLookups).toBeGreaterThan(1);
    expect(sleeps.length).toBe(res.liveLookups - 1);
    expect(sleeps.every((ms) => ms === 1150)).toBe(true);
  });
});

describe('reconcileCentroidCoordinatesFromKnownStreets', () => {
  it('resets extreme (>20km) government outliers first with trusted-city majority guard', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const counts = [14, 3, 2, 5, 1];
    let idx = 0;
    const mockClient = {
      query: async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        return { rows: [], rowCount: counts[idx++] ?? 0 };
      },
    };

    const summary = await reconcileCentroidCoordinatesFromKnownStreets(mockClient as never);
    expect(summary).toEqual({
      resetExtremeOutliers: 14,
      matchedExactHouse: 3,
      matchedFromGeocodeCache: 2,
      matchedStreetAverage: 5,
      markedCentroidApproximated: 1,
    });
    expect(calls[0].sql).toContain('trusted_cities');
    expect(calls[0].sql).toContain('ST_DistanceSphere');
    expect(calls[0].params).toEqual([20]);
  });
});
