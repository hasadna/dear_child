import crypto from 'node:crypto';
import zlib from 'node:zlib';
import {
  CompactMapPinDto,
  TriStateStatus,
} from '../db/daycare-repository.js';
import { DaycareAgeGroup } from '../etl/facilities-resolver.js';

export interface CompactMapPinsPayload {
  v: 2;
  dict: {
    cities: [number, string][];
    tracks: string[];
    licenses: string[];
    ages: DaycareAgeGroup[][];
  };
  /**
   * Each row is a positional tuple (trailing null/0 values trimmed):
   * [0] id
   * [1] name
   * [2] cityIdx
   * [3] address ('' means same as city_name_he)
   * [4] ageIdx
   * [5] lat (5 decimals)
   * [6] lng (5 decimals)
   * [7] trackIdx
   * [8] licenseIdx
   * [9] flags bitmask:
   *     bit 0: subsidized
   *     bit 1: stop_order
   *     bit 2: sanction
   *     bit 3: has_phone
   *     bit 4: includes_friday
   *     bit 5: includes_nutrition
   *     bits 6-7: shelter_status (0=unknown, 1=yes, 2=no)
   *     bits 8-9: cameras_0_3_status (0=unknown, 1=yes, 2=no)
   *     bit 10: tilde
   * [10] moe_symbol | null
   * [11] mol_symbol | null
   * [12] price_nis | null
   * [13] reports_count
   * [14] pin_label | null (null when default '+ הוסף מחיר' or derived from price_nis)
   */
  rows: unknown[][];
}

function encodeTriState(value?: TriStateStatus): number {
  if (value === 'yes') return 1;
  if (value === 'no') return 2;
  return 0;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCompactUuid(id: string): string {
  if (!UUID_RE.test(id)) return id;
  return Buffer.from(id.replace(/-/g, ''), 'hex').toString('base64url');
}

export function encodeCompactMapPins(
  pins: CompactMapPinDto[]
): CompactMapPinsPayload {
  const cities: [number, string][] = [];
  const cityIndexMap = new Map<string, number>();

  const tracks: string[] = [];
  const trackIndexMap = new Map<string, number>();

  const licenses: string[] = [];
  const licenseIndexMap = new Map<string, number>();

  const ages: DaycareAgeGroup[][] = [];
  const ageIndexMap = new Map<string, number>();

  const rows: unknown[][] = new Array(pins.length);

  for (let i = 0; i < pins.length; i += 1) {
    const p = pins[i];

    const cityCode = p.city_code ?? 0;
    const cityName = p.city_name_he || '';
    const cityKey = `${cityCode}\u0000${cityName}`;
    let cityIdx = cityIndexMap.get(cityKey);
    if (cityIdx === undefined) {
      cityIdx = cities.length;
      cityIndexMap.set(cityKey, cityIdx);
      cities.push([cityCode, cityName]);
    }

    const track = p.track || 'private_full_day';
    let trackIdx = trackIndexMap.get(track);
    if (trackIdx === undefined) {
      trackIdx = tracks.length;
      trackIndexMap.set(track, trackIdx);
      tracks.push(track);
    }

    const license = p.license_status || 'municipal_verified';
    let licenseIdx = licenseIndexMap.get(license);
    if (licenseIdx === undefined) {
      licenseIdx = licenses.length;
      licenseIndexMap.set(license, licenseIdx);
      licenses.push(license);
    }

    const ageArr: DaycareAgeGroup[] =
      Array.isArray(p.age_groups) && p.age_groups.length > 0
        ? p.age_groups
        : ['0_1', '1_2', '2_3'];
    const ageKey = ageArr.join(',');
    let ageIdx = ageIndexMap.get(ageKey);
    if (ageIdx === undefined) {
      ageIdx = ages.length;
      ageIndexMap.set(ageKey, ageIdx);
      ages.push(ageArr);
    }

    const flags =
      (p.subsidized ? 1 : 0) |
      (p.stop_order ? 2 : 0) |
      (p.sanction ? 4 : 0) |
      (p.has_phone ? 8 : 0) |
      (p.includes_friday ? 16 : 0) |
      (p.includes_nutrition ? 32 : 0) |
      (encodeTriState(p.shelter_status) << 6) |
      (encodeTriState(p.cameras_0_3_status) << 8) |
      (p.tilde ? 1024 : 0);

    const address =
      p.address && p.address !== cityName ? p.address : '';

    const lat = Math.round(p.lat * 1e5) / 1e5;
    const lng = Math.round(p.lng * 1e5) / 1e5;

    const moe = p.moe_symbol || null;
    const mol = p.mol_symbol || null;
    const price = typeof p.price_nis === 'number' ? p.price_nis : null;
    const reportsCount = p.reports_count || 0;
    const pinLabel =
      price !== null && p.pin_label && p.pin_label !== '+ הוסף מחיר'
        ? p.pin_label
        : null;

    const row: unknown[] = [
      encodeCompactUuid(p.id),
      p.name,
      cityIdx,
      address,
      ageIdx,
      lat,
      lng,
      trackIdx,
      licenseIdx,
      flags,
    ];

    if (
      moe !== null ||
      mol !== null ||
      price !== null ||
      reportsCount > 0 ||
      pinLabel !== null
    ) {
      row.push(moe);
    }
    if (
      mol !== null ||
      price !== null ||
      reportsCount > 0 ||
      pinLabel !== null
    ) {
      row.push(mol);
    }
    if (price !== null || reportsCount > 0 || pinLabel !== null) {
      row.push(price);
    }
    if (reportsCount > 0 || pinLabel !== null) {
      row.push(reportsCount);
    }
    if (pinLabel !== null) {
      row.push(pinLabel);
    }

    rows[i] = row;
  }

  return {
    v: 2,
    dict: {
      cities,
      tracks,
      licenses,
      ages,
    },
    rows,
  };
}

export interface CachedCompressedResponse {
  etag: string;
  jsonBuf: Buffer;
  gzipBuf: Buffer;
  brBuf: Buffer;
  createdAt: number;
}

export class MapPinsResponseCache {
  private readonly entries = new Map<string, CachedCompressedResponse>();
  private readonly inFlight = new Map<string, Promise<CachedCompressedResponse>>();
  private readonly ttlMs: number;
  private readonly staleWhileRevalidateMs: number;

  constructor(ttlMs = 5 * 60 * 1000, staleWhileRevalidateMs = 15 * 60 * 1000) {
    this.ttlMs = ttlMs;
    this.staleWhileRevalidateMs = staleWhileRevalidateMs;
  }

  private buildEntry(payload: unknown): CachedCompressedResponse {
    const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
    const etag = `"${crypto.createHash('sha1').update(jsonBuf).digest('base64url').slice(0, 20)}"`;
    const gzipBuf = zlib.gzipSync(jsonBuf, { level: 6 });
    const brBuf = zlib.brotliCompressSync(jsonBuf, {
      params: {
        [zlib.constants.BROTLI_PARAM_QUALITY]: 9,
      },
    });
    return {
      etag,
      jsonBuf,
      gzipBuf,
      brBuf,
      createdAt: Date.now(),
    };
  }

  async getOrBuild(
    key: string,
    builder: () => Promise<unknown>
  ): Promise<CachedCompressedResponse> {
    const now = Date.now();
    const existing = this.entries.get(key);
    if (existing) {
      const age = now - existing.createdAt;
      if (age < this.ttlMs) {
        return existing;
      }
      if (age < this.staleWhileRevalidateMs) {
        // החזרה מיידית של הגרסה הקיימת + ריענון שקט ברקע
        if (!this.inFlight.has(key)) {
          const refreshPromise = builder()
            .then((payload) => {
              const next = this.buildEntry(payload);
              this.entries.set(key, next);
              return next;
            })
            .finally(() => {
              this.inFlight.delete(key);
            });
          this.inFlight.set(key, refreshPromise);
          refreshPromise.catch(() => {
            // שגיאת רענון רקע לא מפילה בקשה קיימת
          });
        }
        return existing;
      }
    }

    const pending = this.inFlight.get(key);
    if (pending) {
      return pending;
    }

    const promise = builder()
      .then((payload) => {
        const entry = this.buildEntry(payload);
        this.entries.set(key, entry);
        return entry;
      })
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  invalidateAll(): void {
    this.entries.clear();
  }
}
