import {
  AutocompleteLocationDto,
  DaycareDetailDto,
} from '../services/api-client';
import { ActiveFilters } from '../components/shell/FiltersBar';

export type DaycareSortMode =
  | 'name_asc'
  | 'name_desc'
  | 'distance_asc'
  | 'distance_desc'
  | 'age_asc'
  | 'age_desc'
  | 'price_asc'
  | 'price_desc'
  | 'license_asc'
  | 'license_desc'
  | 'reports_desc';

export interface GeoReferencePoint {
  lat: number;
  lon: number;
}

export const SAVED_DAYCARES_STORAGE_KEY = 'yh_saved_daycares_v1';
export const RECENT_SEARCHES_STORAGE_KEY = 'yh_recent_searches_v1';

const HEBREW_COLLATOR = new Intl.Collator('he', { numeric: true });

export function computeDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * מציג מרחק אווירי + אומדן דקות הליכה עירונית עם עגלה (מקדם עירוניות ×1.25, מהירות ~4.5 קמ"ש = 75 מ'/דקה)
 */
export function formatDistanceAndWalkHe(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  const roundedMeters = Math.round(meters);
  const walkMinutes = Math.max(1, Math.round((meters * 1.25) / 75));
  const walkLabel =
    walkMinutes === 1 ? 'דקת הליכה' : `${walkMinutes} דקות הליכה`;

  if (roundedMeters < 1000) {
    const displayM =
      roundedMeters < 50 ? roundedMeters : Math.round(roundedMeters / 10) * 10;
    return `${displayM} מ׳ · ${walkLabel}`;
  }

  const km = meters / 1000;
  const kmText =
    km < 10 ? km.toFixed(1).replace(/\.0$/, '') : String(Math.round(km));
  if (meters <= 2500) {
    return `${kmText} ק״מ · ${walkLabel}`;
  }
  return `${kmText} ק״מ`;
}

/**
 * מזהה שמות מסגרות המבוססים על קוד מספרי גנרי בלבד כדי להציג מסגרות עם שם אמיתי לפניהן במיון האלפביתי
 */
export function isCodeOnlyDisplayName(name: string): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed || trimmed === 'מסגרת חינוך') return true;
  if (/^\d+$/.test(trimmed)) return true;
  if (/^\d{1,5}(?:(?:\s*[-_/]\s*|\s+)\d{1,5})+$/.test(trimmed)) return true;
  if (/^(?:גן ילדים|מעון יום|משפחתון מפוקח)\s*\(קוד\s+[^)]+\)$/.test(trimmed)) {
    return true;
  }
  if (/^גן\s+\d+$/.test(trimmed)) return true;
  return false;
}

function compareByNameDemotingCodes(
  a: DaycareDetailDto,
  b: DaycareDetailDto
): number {
  const aCode = isCodeOnlyDisplayName(a.name) ? 1 : 0;
  const bCode = isCodeOnlyDisplayName(b.name) ? 1 : 0;
  if (aCode !== bCode) return aCode - bCode;
  return HEBREW_COLLATOR.compare(a.name, b.name);
}

function minAgeNumeric(d: DaycareDetailDto): number {
  let min = 99;
  for (const ag of d.target_age_groups || []) {
    if (ag.startsWith('0')) min = Math.min(min, 0);
    else if (ag.startsWith('1')) min = Math.min(min, 1);
    else if (ag.startsWith('2')) min = Math.min(min, 2);
    else if (ag.startsWith('3')) min = Math.min(min, 3);
  }
  return min;
}

function licenseRank(d: DaycareDetailDto): number {
  if (d.has_active_stop_order) return 4;
  if (d.license_icon_code === 'valid') return 1;
  if (d.license_icon_code === 'in_progress') return 2;
  return 3;
}

export function sortDaycares(
  items: DaycareDetailDto[],
  sortMode: DaycareSortMode,
  referencePoint?: GeoReferencePoint | null,
  isPreSortedByName = false
): DaycareDetailDto[] {
  if (items.length <= 1) return items;

  if (
    (sortMode === 'distance_asc' || sortMode === 'distance_desc') &&
    referencePoint
  ) {
    const dir = sortMode === 'distance_asc' ? 1 : -1;
    const withDist = items.map((item) => ({
      item,
      dist: computeDistanceMeters(
        referencePoint.lat,
        referencePoint.lon,
        item.lat,
        item.lon
      ),
    }));
    withDist.sort(
      (a, b) =>
        (a.dist - b.dist) * dir || compareByNameDemotingCodes(a.item, b.item)
    );
    return withDist.map((x) => x.item);
  }

  if (sortMode === 'price_asc' || sortMode === 'price_desc') {
    const dir = sortMode === 'price_asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      const aHas = a.headline_price_nis !== null && a.display_mode !== 'no_price';
      const bHas = b.headline_price_nis !== null && b.display_mode !== 'no_price';
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (aHas && bHas && a.headline_price_nis !== b.headline_price_nis) {
        return ((a.headline_price_nis as number) - (b.headline_price_nis as number)) * dir;
      }
      return compareByNameDemotingCodes(a, b);
    });
  }

  if (sortMode === 'age_asc' || sortMode === 'age_desc') {
    const dir = sortMode === 'age_asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      const diff = (minAgeNumeric(a) - minAgeNumeric(b)) * dir;
      if (diff !== 0) return diff;
      return compareByNameDemotingCodes(a, b);
    });
  }

  if (sortMode === 'license_asc' || sortMode === 'license_desc') {
    const dir = sortMode === 'license_asc' ? 1 : -1;
    return [...items].sort((a, b) => {
      const diff = (licenseRank(a) - licenseRank(b)) * dir;
      if (diff !== 0) return diff;
      return compareByNameDemotingCodes(a, b);
    });
  }

  if (sortMode === 'reports_desc') {
    return [...items].sort((a, b) => {
      const diff = (b.active_reports_count || 0) - (a.active_reports_count || 0);
      if (diff !== 0) return diff;
      const aHas = a.headline_price_nis !== null ? 1 : 0;
      const bHas = b.headline_price_nis !== null ? 1 : 0;
      if (aHas !== bHas) return bHas - aHas;
      return compareByNameDemotingCodes(a, b);
    });
  }

  if (sortMode === 'name_desc') {
    return [...items].sort((a, b) => {
      const aCode = isCodeOnlyDisplayName(a.name) ? 1 : 0;
      const bCode = isCodeOnlyDisplayName(b.name) ? 1 : 0;
      if (aCode !== bCode) return aCode - bCode;
      return HEBREW_COLLATOR.compare(b.name, a.name);
    });
  }

  if (isPreSortedByName) return items;
  return [...items].sort(compareByNameDemotingCodes);
}

/**
 * מועדפים ("גנים שאהבתי" ❤️) מקומיים ב-100% בדפדפן (Zero-PII — ללא שרת וללא עוגיות)
 */
export function loadSavedDaycareIds(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(SAVED_DAYCARES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .slice(0, 60);
  } catch {
    return [];
  }
}

export function saveSavedDaycareIds(ids: string[]): string[] {
  const unique = Array.from(
    new Set(ids.map((s) => s.trim()).filter(Boolean))
  ).slice(0, 60);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        SAVED_DAYCARES_STORAGE_KEY,
        JSON.stringify(unique)
      );
    } catch {
      // ignore storage quota failure
    }
  }
  return unique;
}

export function toggleSavedDaycareId(
  id: string,
  currentIds?: string[]
): string[] {
  const base = currentIds ?? loadSavedDaycareIds();
  const exists = base.includes(id);
  const next = exists ? base.filter((x) => x !== id) : [...base, id];
  return saveSavedDaycareIds(next);
}

export function buildSavedListShareUrl(
  origin: string,
  savedIds: string[]
): string {
  const cleanOrigin = origin.replace(/\/$/, '');
  const cleanIds = savedIds.map((s) => s.trim()).filter(Boolean);
  if (cleanIds.length === 0) return `${cleanOrigin}/`;
  const params = new URLSearchParams();
  params.set('saved', cleanIds.join(','));
  return `${cleanOrigin}/?${params.toString()}`;
}

/**
 * היסטוריית חיפושים אחרונים מקומית ב-localStorage (Zero-PII)
 */
export function loadRecentSearches(): AutocompleteLocationDto[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (it): it is AutocompleteLocationDto =>
          Boolean(it && typeof it === 'object' && typeof it.label_he === 'string')
      )
      .slice(0, 30);
  } catch {
    return [];
  }
}

export function pushRecentSearch(
  suggestion: AutocompleteLocationDto
): AutocompleteLocationDto[] {
  const existing = loadRecentSearches();
  const deduped = [
    suggestion,
    ...existing.filter(
      (it) =>
        !(it.kind === suggestion.kind && it.label_he === suggestion.label_he)
    ),
  ].slice(0, 30);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(
        RECENT_SEARCHES_STORAGE_KEY,
        JSON.stringify(deduped)
      );
    } catch {
      // ignore
    }
  }
  return deduped;
}

export function clearRecentSearches(): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(RECENT_SEARCHES_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export interface PriceHistogramBin {
  binMin: number;
  binMax: number;
  count: number;
  heightPct: number;
}

export function computePriceHistogramBins(
  pricesNis: number[],
  binCount = 16,
  minPrice = 0,
  maxPrice = 10000
): PriceHistogramBin[] {
  const safeBins = Math.max(4, binCount);
  const step = (maxPrice - minPrice) / safeBins;
  const counts = new Array<number>(safeBins).fill(0);

  for (const p of pricesNis) {
    if (!Number.isFinite(p) || p < minPrice) continue;
    const rawIdx = Math.floor((Math.min(p, maxPrice) - minPrice) / step);
    const idx = Math.min(safeBins - 1, Math.max(0, rawIdx));
    counts[idx] += 1;
  }

  const maxCount = Math.max(0, ...counts);
  return counts.map((count, idx) => ({
    binMin: Math.round(minPrice + idx * step),
    binMax: Math.round(minPrice + (idx + 1) * step),
    count,
    heightPct:
      maxCount === 0
        ? 0
        : count === 0
          ? 0
          : Math.max(12, Math.round((count / maxCount) * 100)),
  }));
}

export interface WorkspaceUrlState {
  filters: ActiveFilters;
  sortMode?: DaycareSortMode;
  savedOnly?: boolean;
  savedIdsFromUrl?: string[];
  addressPin?: { label: string; lat: number; lon: number } | null;
  addressRadiusMeters?: number;
  daycareId?: string | null;
  admin?: boolean;
}

export function serializeWorkspaceUrlParams(state: WorkspaceUrlState): string {
  const params = new URLSearchParams();
  if (state.admin) params.set('admin', '1');
  if (state.daycareId) params.set('daycare', state.daycareId);

  const f = state.filters;
  if (f.ageGroups.length > 0) params.set('age', f.ageGroups.join(','));
  if (f.licensing.length > 0) params.set('lic', f.licensing.join(','));
  if (f.subsidy.length > 0) params.set('sub', f.subsidy.join(','));
  if (f.features.length > 0) params.set('feat', f.features.join(','));
  if (f.priceMin !== null && f.priceMin !== undefined && f.priceMin > 0) {
    params.set('pmin', String(f.priceMin));
  }
  if (f.priceMax !== null && f.priceMax !== undefined && f.priceMax < 10000) {
    params.set('pmax', String(f.priceMax));
  }
  if (f.hasPriceOnly) params.set('priced', '1');
  if (state.savedOnly) params.set('savedOnly', '1');
  if (state.savedIdsFromUrl && state.savedIdsFromUrl.length > 0) {
    params.set('saved', state.savedIdsFromUrl.join(','));
  }
  if (state.sortMode && state.sortMode !== 'name_asc') {
    params.set('sort', state.sortMode);
  }
  if (state.addressPin) {
    params.set('alat', state.addressPin.lat.toFixed(5));
    params.set('alon', state.addressPin.lon.toFixed(5));
    params.set('alabel', state.addressPin.label);
    if (state.addressRadiusMeters && state.addressRadiusMeters !== 1000) {
      params.set('arad', String(Math.round(state.addressRadiusMeters)));
    }
  }
  return params.toString();
}

export function parseWorkspaceUrlParams(search: string): {
  ageGroups: string[];
  licensing: string[];
  subsidy: string[];
  features: string[];
  priceMin: number | null;
  priceMax: number | null;
  hasPriceOnly: boolean;
  sortMode: DaycareSortMode | null;
  savedOnly: boolean;
  savedIdsFromUrl: string[];
  addressPin: { label: string; lat: number; lon: number } | null;
  addressRadiusMeters: number | null;
} {
  const params = new URLSearchParams(search);
  const splitList = (key: string) =>
    (params.get(key) || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const pminRaw = params.get('pmin');
  const pmaxRaw = params.get('pmax');
  const pmin =
    pminRaw !== null && Number.isFinite(Number(pminRaw))
      ? Number(pminRaw)
      : null;
  const pmax =
    pmaxRaw !== null && Number.isFinite(Number(pmaxRaw))
      ? Number(pmaxRaw)
      : null;

  const rawSort = params.get('sort');
  const validSorts: DaycareSortMode[] = [
    'name_asc',
    'name_desc',
    'distance_asc',
    'distance_desc',
    'age_asc',
    'age_desc',
    'price_asc',
    'price_desc',
    'license_asc',
    'license_desc',
    'reports_desc',
  ];
  const sortMode =
    rawSort && validSorts.includes(rawSort as DaycareSortMode)
      ? (rawSort as DaycareSortMode)
      : null;

  const alat = params.get('alat');
  const alon = params.get('alon');
  const alabel = params.get('alabel');
  let addressPin: { label: string; lat: number; lon: number } | null = null;
  if (
    alat !== null &&
    alon !== null &&
    Number.isFinite(Number(alat)) &&
    Number.isFinite(Number(alon))
  ) {
    addressPin = {
      lat: Number(alat),
      lon: Number(alon),
      label: alabel || 'מיקום נבחר',
    };
  }

  const aradRaw = params.get('arad');
  const addressRadiusMeters =
    aradRaw !== null && Number.isFinite(Number(aradRaw)) && Number(aradRaw) >= 50
      ? Number(aradRaw)
      : null;

  return {
    ageGroups: splitList('age'),
    licensing: splitList('lic'),
    subsidy: splitList('sub'),
    features: splitList('feat'),
    priceMin: pmin,
    priceMax: pmax,
    hasPriceOnly: params.get('priced') === '1',
    sortMode,
    savedOnly: params.get('savedOnly') === '1',
    savedIdsFromUrl: splitList('saved'),
    addressPin,
    addressRadiusMeters,
  };
}
