import { createHash } from 'node:crypto';
import {
  BASELINE_ISRAEL_CITIES,
  DynamicCityEntry,
  normalizeCityName,
  normalizeStreetName,
} from '../db/seed-dictionaries.js';
import {
  sanitizeMoEOperatorCorpId,
  sanitizeOperatorEntityName,
} from '../security/nullifiers.js';
import {
  cleanSymbol,
  haversineDistanceMeters,
  itmToWgs84,
  splitStreetAndHouseNumber,
} from './csv-utils.js';
import {
  DaycareAgeGroup,
  DaycareLicenseStatus,
  normalizeDaycareName,
} from './facilities-resolver.js';

export type FrameworkTrack =
  | 'private_full_day'
  | 'private_half_day'
  | 'symbol_regulated'
  | 'municipal_tzaharon'
  | 'rehab_or_welfare';

export type LicensingRegime =
  | 'daycare_law_0_3'
  | 'schools_law_3_6'
  | 'municipal_public'
  | 'exempt_small_home';

export interface ExternalSourceProvenance {
  sourceSystem:
    | 'facilities_datapackage'
    | 'obudget'
    | 'moe_getmeonot'
    | 'moe_mosdot'
    | 'moe_mirsham_sanctions'
    | 'mol_daycare'
    | 'welfare'
    | 'tlv_gis_925'
    | 'tlv_gis_624';
  externalRecordId: string;
  sourceLicense: 'ODbL-1.0' | 'CC-BY-SA-4.0' | 'data.gov.il' | 'TLV-OpenData';
  rawStatusText?: string;
}

export interface CanonicalDaycareCandidate {
  externalFacilityId?: string | null;
  obudgetFacilityId?: string | null;
  moeSymbol?: string | null;
  molSymbol?: string | null;
  welfareSymbol?: string | null;
  municipalGisId?: string | null;

  displayName: string;
  officialRegistryName?: string | null;
  normalizedName: string;

  ageGroupsSupported: DaycareAgeGroup[];
  primaryTrack: FrameworkTrack;
  licensingRegime: LicensingRegime;

  cityCode: number;
  cityNameHe: string;
  neighborhoodHe?: string | null;
  streetNameHe?: string | null;
  houseNumberPublic?: string | null;
  fullAddressPublic: string;
  lat: number;
  lng: number;
  isLocationApproximated?: boolean;
  needsGeocoding?: boolean;

  operatorEntityName?: string | null;
  operatorCorpId?: string | null;
  officialPhonePublic?: string | null;
  officialCapacity?: number | null;

  licenseStatus: DaycareLicenseStatus;
  isSubsidizedSymbol: boolean;
  hasActiveStopOrder: boolean;
  hasOfficialSanction: boolean;
  officialSanctionDate?: string | null;
  officialSanctionText?: string | null;
  officialShelterStatus?: 'yes' | 'no' | 'unknown';

  primaryOfficialSource: string;
  provenance: ExternalSourceProvenance;
}

export const TLV_FALLBACK_LAT = 32.0853;
export const TLV_FALLBACK_LNG = 34.7818;

export function isTelAvivFallbackCoord(
  cityCode: number,
  lat: number | null | undefined,
  lng: number | null | undefined
): boolean {
  if (cityCode === 5000) return false;
  if (lat === null || lat === undefined || lng === null || lng === undefined) {
    return false;
  }
  return (
    Math.abs(lat - TLV_FALLBACK_LAT) < 0.0002 &&
    Math.abs(lng - TLV_FALLBACK_LNG) < 0.0002
  );
}

const CITY_LOOKUP_BY_NORM = new Map<
  string,
  { cityCode: number; cityNameHe: string; lat: number | null; lng: number | null }
>();
const CITY_LOOKUP_BY_CODE = new Map<
  number,
  { cityCode: number; cityNameHe: string; lat: number | null; lng: number | null }
>();

for (const c of BASELINE_ISRAEL_CITIES) {
  CITY_LOOKUP_BY_NORM.set(normalizeCityName(c.cityNameHe), c);
  CITY_LOOKUP_BY_CODE.set(c.cityCode, c);
}

const BASELINE_CITY_CODES = new Set(
  BASELINE_ISRAEL_CITIES.map((c) => c.cityCode)
);

/**
 * רישום מילון היישובים המלא (שנטען מ-data.gov.il) במנוע הפענוח בזיכרון.
 * מתעלם מסנטרואיד שגוי של תל אביב (32.0853, 34.7818) עבור יישובים שאינם תל אביב.
 */
export function registerDynamicCities(cities: DynamicCityEntry[]): void {
  for (const c of cities) {
    const norm = normalizeCityName(c.cityNameHe);
    const hasRealCentroid =
      c.lat !== null &&
      c.lng !== null &&
      Number.isFinite(c.lat) &&
      Number.isFinite(c.lng) &&
      !isTelAvivFallbackCoord(c.cityCode, c.lat, c.lng);
    const sanitized = {
      cityCode: c.cityCode,
      cityNameHe: c.cityNameHe,
      lat: hasRealCentroid ? c.lat : null,
      lng: hasRealCentroid ? c.lng : null,
    };
    const existingByCode = CITY_LOOKUP_BY_CODE.get(c.cityCode);
    if (!existingByCode || (existingByCode.lat === null && sanitized.lat !== null)) {
      CITY_LOOKUP_BY_CODE.set(c.cityCode, sanitized);
    }
    const existingByNorm = CITY_LOOKUP_BY_NORM.get(norm);
    if (!existingByNorm || (existingByNorm.lat === null && sanitized.lat !== null)) {
      CITY_LOOKUP_BY_NORM.set(norm, sanitized);
    }
  }
}

/**
 * חישוב מזהה דטרמיניסטי בן 8 תווים (md5(_id)[:8]) לתאימות מלאה מול חבילות הדאטה הפתוח בסדנא
 */
export function computeDeterministicFacilityId(canonicalId: string): string {
  return createHash('md5').update(canonicalId.trim()).digest('hex').slice(0, 8);
}

const EXCLUDED_WELFARE_TYPES = ['מועדונית', 'מרכז הורים', 'מרכז חירום', 'פנימיה', 'אומנה'];

function isExcludedWelfareType(typeText?: string | null): boolean {
  if (!typeText) return false;
  return EXCLUDED_WELFARE_TYPES.some((bad) => typeText.includes(bad));
}

/**
 * ניקוי שם תצוגה של מסגרת חינוך:
 * 1. החלפת שגיאות נוסחת אקסל (#NAME?, #REF!, #VALUE!, #N/A)
 * 2. תיקון סוגריים הפוכים מייצוא עברית-ויזואלית של משרד החינוך ("(סולם (חינוך מיוחד" -> "סולם (חינוך מיוחד)")
 * 3. המרת קווים תחתונים (_) לרווחים והסרת קידומות מספריות פנימיות ("01-", "07 ", "100 ", "103_")
 * 4. הסרת תווי פיסוק/מירכאות פותחות עודפות ורווחים כפולים
 */
export function sanitizeDaycareDisplayName(rawName: string): string {
  let cleaned = rawName.trim();
  if (!cleaned || /^#(NAME\?|REF!|VALUE!|N\/A)$/i.test(cleaned)) {
    return 'מסגרת חינוך';
  }

  // תיקון תבנית סוגריים הפוכים בסוף מחרוזת עברית: "(שם (תוספת" או ")שם )9" -> "שם (תוספת)"
  const visualParenMatch = cleaned.match(/^([()])(.+?)\1([^()]+)$/);
  if (visualParenMatch) {
    cleaned = `${visualParenMatch[2].trim()} (${visualParenMatch[3].trim()})`;
  }

  // החלפת קווים תחתונים לרווחים וניקוי רווחים כפולים
  cleaned = cleaned.replace(/_+/g, ' ').replace(/\s+/g, ' ').trim();

  // תיקון תקלדת מקור ידועה ("9ית צפאפא" -> "בית צפאפא")
  cleaned = cleaned.replace(/^9ית(?=\s)/, 'בית');

  // הסרת קידומות מספריות/אות פנימיות ("01-", "07 ", "100 ", "5א ", "27ב- ", "11 ב' ") כאשר אחריהן מופיע שם אמיתי
  cleaned = cleaned.replace(
    /^\d{1,4}(?:[א-ת]['״׳]?)?[\s\-–—./]+(?=[א-תa-zA-Z"'״׳])/,
    ''
  );

  // הסרת תווי פיסוק ומירכאות פותחות עודפות בתחילת השם
  cleaned = cleaned
    .replace(/^[-–—.,/+*=\s]+/, '')
    .replace(/^["'״׳]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  // אם נותר סוגר פותח/סוגר בודד בתחילת השם ללא זוג — מסירים אותו
  if (
    (cleaned.startsWith('(') && !cleaned.includes(')')) ||
    (cleaned.startsWith(')') && !cleaned.includes('('))
  ) {
    cleaned = cleaned.slice(1).trim();
  }

  // אם נותר קוד מספרי עם מפרידים או רווחים (כגון "200-13", "21-002", "200 - 13", "21_002" או "14-003-2") — מציגים שם ברור להורה
  if (/^\d{1,5}(?:(?:\s*[-_/]\s*|\s+)\d{1,5})+$/.test(cleaned)) {
    const normalizedCode = cleaned.replace(/(?:\s*[-_/]\s*|\s+)/g, '-');
    return `גן ילדים (קוד ${normalizedCode})`;
  }

  // אם נותר מספר בלבד (למשל "002" או "399" בגני עירייה) — מציגים כ"גן <מספר>"
  if (/^\d+$/.test(cleaned)) {
    return `גן ${cleaned}`;
  }

  return cleaned || rawName.trim();
}

/**
 * בדיקה האם שם המסגרת מבוסס על קוד מספרי / שם גנרי בלבד (לצורך שדרוג לשם אמיתי בעת מיזוג ישויות וסדר מיון)
 */
export function isCodeOnlyDaycareName(name: string): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed) return true;
  if (trimmed === 'מסגרת חינוך') return true;
  if (/^\d+$/.test(trimmed)) return true;
  if (/^\d{1,5}(?:(?:\s*[-_/]\s*|\s+)\d{1,5})+$/.test(trimmed)) return true;
  if (/^(?:גן ילדים|מעון יום|משפחתון מפוקח)\s*\(קוד\s+[^)]+\)$/.test(trimmed)) {
    return true;
  }
  if (/^גן\s+\d+$/.test(trimmed)) return true;
  return false;
}

function isValidIsraelCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 29.4 &&
    lat <= 33.4 &&
    lng >= 34.2 &&
    lng <= 35.9
  );
}

/**
 * זיהוי סמל יישוב למ"ס מתוך קוד או שם יישוב (תומך גם בקודי משרד החינוך בני 5 ספרות עם ספרת ביקורת כגון 50005 -> 5000)
 */
export function resolveCityCodeAndName(
  rawCode?: string | number | null,
  rawCityName?: string | null
): {
  cityCode: number;
  cityNameHe: string;
  defaultLat: number | null;
  defaultLng: number | null;
} | null {
  if (rawCityName) {
    const norm = normalizeCityName(rawCityName);
    const byName = CITY_LOOKUP_BY_NORM.get(norm);
    if (byName) {
      return {
        cityCode: byName.cityCode,
        cityNameHe: byName.cityNameHe,
        defaultLat: byName.lat,
        defaultLng: byName.lng,
      };
    }
  }

  if (rawCode !== null && rawCode !== undefined && String(rawCode).trim() !== '') {
    const num = Number(String(rawCode).trim());
    if (Number.isInteger(num) && num > 0) {
      const direct = CITY_LOOKUP_BY_CODE.get(num);
      if (direct) {
        return {
          cityCode: direct.cityCode,
          cityNameHe: direct.cityNameHe,
          defaultLat: direct.lat,
          defaultLng: direct.lng,
        };
      }
      // בקובץ GetMeonot קוד היישוב כולל לעיתים ספרת ביקורת אחרונה (למשל 50005 עבור ת"א 5000, 87007 עבור רעננה 8700)
      const withoutCheckDigit = Math.floor(num / 10);
      const byTruncated = CITY_LOOKUP_BY_CODE.get(withoutCheckDigit);
      if (byTruncated) {
        return {
          cityCode: byTruncated.cityCode,
          cityNameHe: byTruncated.cityNameHe,
          defaultLat: byTruncated.lat,
          defaultLng: byTruncated.lng,
        };
      }
    }
  }

  return null;
}

/**
 * 1. פענוח שורה מקובץ המסגרות הארצי המעובד (facilities.csv / obudget — D-36)
 * מתעלם לחלוטין מעמודות manager_name (Zero-PII).
 */
export function parseProcessedFacilitiesCsvRow(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const facilityKind = (
    row.resolved_facility_kind ||
    row.info_facility_kind ||
    ''
  ).trim();
  if (facilityKind && facilityKind !== 'education') {
    return null;
  }

  const cityInfo = resolveCityCodeAndName(
    row.official_moh_city_code,
    row.workspace_city ||
      row.info_city ||
      row.official_moe_city ||
      row.official_mol_city
  );
  if (!cityInfo) return null;

  const rawLat = Number(row.resolved_lat || row.info_lat || 0);
  const rawLng = Number(row.resolved_lng || row.info_lng || 0);
  const hasGoodCoords =
    isValidIsraelCoordinate(rawLat, rawLng) &&
    !isTelAvivFallbackCoord(cityInfo.cityCode, rawLat, rawLng);
  const lat = hasGoodCoords ? rawLat : (cityInfo.defaultLat ?? 0);
  const lng = hasGoodCoords ? rawLng : (cityInfo.defaultLng ?? 0);

  const displayName = (
    row.resolved_name ||
    row.official_moe_name ||
    row.official_mol_name ||
    row.official_welfare_name ||
    ''
  ).trim();
  if (!displayName) return null;

  const moeSymbol =
    cleanSymbol(row.official_moe_symbol) ||
    (row.resolved_source === 'moe' ? cleanSymbol(row.resolved_symbol) : null);
  const molSymbol =
    cleanSymbol(row.official_mol_symbol) ||
    cleanSymbol(row.official_moe_mol_symbol) ||
    (row.resolved_source === 'mol' || row.resolved_source === 'labor'
      ? cleanSymbol(row.resolved_symbol)
      : null);
  const welfareSymbol =
    cleanSymbol(row.official_welfare_symbol) ||
    (row.resolved_source === 'welfare' ? cleanSymbol(row.resolved_symbol) : null);

  const isSubsidized =
    row.resolved_subsidized?.toLowerCase() === 'true' || Boolean(molSymbol);

  const rawLicense = (
    row.resolved_license_status ||
    row.official_moe_license_status ||
    ''
  ).trim();
  let licenseStatus: DaycareLicenseStatus = 'municipal_verified';
  if (rawLicense === 'רישיון בתוקף') {
    licenseStatus = isSubsidized ? 'symbol_recognized' : 'active_license';
  } else if (rawLicense === 'בתהליך רישוי') {
    licenseStatus = 'in_licensing_process';
  } else if (isSubsidized) {
    licenseStatus = 'symbol_recognized';
  }

  const fullAddress =
    (
      row.resolved_formatted_address ||
      row.resolved_address ||
      row.info_formatted_address ||
      row.official_moe_address ||
      row.official_mol_address ||
      cityInfo.cityNameHe
    ).trim();
  const { streetNameHe, houseNumber } = splitStreetAndHouseNumber(fullAddress);

  const babiesCap = Number(row.official_mol_total_places_babies || 0);
  const toddlersCap = Number(row.official_mol_total_places_toddlers || 0);
  const adultsCap = Number(row.official_mol_total_places_adults || 0);
  const welfareCap = Number(row.official_welfare_capacity || 0);
  const totalCap = babiesCap + toddlersCap + adultsCap || welfareCap;

  const rawOwner =
    row.official_mol_org_name ||
    row.official_moe_owner ||
    row.official_welfare_org ||
    null;

  const externalId = (row.id || row.info_id_slug || '').trim();
  if (!externalId) return null;

  return {
    externalFacilityId: externalId,
    obudgetFacilityId: (row.info_id || '').trim() || null,
    moeSymbol,
    molSymbol,
    welfareSymbol,
    displayName,
    officialRegistryName:
      (row.official_moe_name || row.official_mol_name || displayName).trim(),
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: ['0_1', '1_2', '2_3'],
    primaryTrack: isSubsidized ? 'symbol_regulated' : 'private_full_day',
    licensingRegime: 'daycare_law_0_3',
    cityCode: cityInfo.cityCode,
    cityNameHe: cityInfo.cityNameHe,
    streetNameHe: streetNameHe ? normalizeStreetName(streetNameHe) : null,
    houseNumberPublic: houseNumber,
    fullAddressPublic: fullAddress,
    lat,
    lng,
    isLocationApproximated: !hasGoodCoords,
    needsGeocoding: !hasGoodCoords,
    operatorEntityName: sanitizeOperatorEntityName(rawOwner, null),
    operatorCorpId: null,
    officialPhonePublic: (row.resolved_phone || row.official_moe_phone || row.official_mol_phone || '').trim() || null,
    officialCapacity: totalCap > 0 ? totalCap : null,
    licenseStatus,
    isSubsidizedSymbol: isSubsidized,
    hasActiveStopOrder: false,
    hasOfficialSanction: false,
    primaryOfficialSource: 'facilities_datapackage',
    provenance: {
      sourceSystem: 'facilities_datapackage',
      externalRecordId: externalId,
      sourceLicense: 'ODbL-1.0',
      rawStatusText: rawLicense || undefined,
    },
  };
}

/**
 * 2. פענוח שורה ממרשם מעונות היום המורשים של משרד החינוך (GetMeonotExcel — גילאי 0–3)
 * מיישם את חוק הברזל D-23: מסנן בזיכרון מספרי ת"ז של עוסקים יחידים ב-semeL_BAALUT ומתעלם משמות מנהלים.
 */
export function parseMoELicensedDaycareRow(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const moeSymbol = cleanSymbol(row.semeL_MISGERET_IRGUNIT);
  const displayName = (row.sheM_MISGERET_IRGUNIT || '').trim();
  if (!moeSymbol || !displayName) return null;

  const cityInfo = resolveCityCodeAndName(
    row.codE_YISHUV_MISGERET,
    row.yishuV_MISGERET
  );
  if (!cityInfo) return null;

  const molSymbol = cleanSymbol(row.semeL_MAON_KLKALA_MEHASAVA);
  const rawBaalutId = row.semeL_BAALUT ?? row.semeL_BAALUT_redacted ?? null;
  const corpId = sanitizeMoEOperatorCorpId(rawBaalutId);
  const entityName = sanitizeOperatorEntityName(row.sheM_BAALUT, corpId);

  const statusText = (row.teuR_STATUS_RISHUY || '').trim();
  const stageText = (row.teuR_SHLAV_TIPUL || '').trim();
  const hasStopOrder = stageText.includes('צו הפסקה') || statusText.includes('צו הפסקה');

  let licenseStatus: DaycareLicenseStatus = 'active_license';
  if (hasStopOrder) {
    licenseStatus = 'stop_order_active';
  } else if (statusText === 'בתהליך רישוי') {
    licenseStatus = 'in_licensing_process';
  } else if (molSymbol) {
    licenseStatus = 'symbol_recognized';
  }

  const streetRaw = (row.rechoV_MISGERET || '').trim();
  const houseNum = (row.mispaR_BAIT || '').trim() || null;
  const fullAddress = streetRaw
    ? `${streetRaw}${houseNum ? ` ${houseNum}` : ''}, ${cityInfo.cityNameHe}`
    : cityInfo.cityNameHe;

  const prefix = (row.kidomeT_TELEPHONE || '').trim();
  const phoneNum = (row.telephonE_MAON || '').trim();
  const phone =
    prefix && phoneNum ? `${prefix}-${phoneNum}` : phoneNum || null;

  return {
    moeSymbol,
    molSymbol,
    displayName,
    officialRegistryName: displayName,
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: ['0_1', '1_2', '2_3'],
    primaryTrack: molSymbol ? 'symbol_regulated' : 'private_full_day',
    licensingRegime: 'daycare_law_0_3',
    cityCode: cityInfo.cityCode,
    cityNameHe: cityInfo.cityNameHe,
    streetNameHe: streetRaw ? normalizeStreetName(streetRaw) : null,
    houseNumberPublic: houseNum,
    fullAddressPublic: fullAddress,
    lat: cityInfo.defaultLat ?? 0,
    lng: cityInfo.defaultLng ?? 0,
    isLocationApproximated: true,
    needsGeocoding: true,
    operatorEntityName: entityName,
    operatorCorpId: corpId,
    officialPhonePublic: phone,
    licenseStatus,
    isSubsidizedSymbol: Boolean(molSymbol),
    hasActiveStopOrder: hasStopOrder,
    hasOfficialSanction: false,
    primaryOfficialSource: 'moe_getmeonot',
    provenance: {
      sourceSystem: 'moe_getmeonot',
      externalRecordId: moeSymbol,
      sourceLicense: 'data.gov.il',
      rawStatusText: hasStopOrder ? `${statusText} (${stageText})` : statusText,
    },
  };
}

/**
 * 3. פענוח שורה ממרשם העיצומים הכספיים של משרד החינוך (mirsham.xlsx — סעיף 53(א)(6) לחוק הפיקוח)
 */
export interface SanctionRecord {
  moeSymbol?: string | null;
  daycareName: string;
  normalizedName: string;
  operatorEntityName: string;
  rawAddress: string;
  sanctionDate: string | null;
  sanctionText: string;
}

export function parseMoEFinancialSanctionRow(
  row: Record<string, string>
): SanctionRecord | null {
  const daycareName = (row['שם המעון המפר'] || '').trim();
  const sanctionText = (row['מהות ההפרה שבשלה הוטל העיצום'] || '').trim();
  if (!daycareName || !sanctionText) return null;

  const rawOwner = (row['שם בעלות המעון'] || '').trim();
  const operatorEntityName =
    sanitizeOperatorEntityName(rawOwner, null) || 'עוסק יחיד';
  const rawDate = (row['תאריך הטלת העיצום'] || '').trim();
  const sanctionDate = rawDate ? rawDate.slice(0, 10) : null;

  return {
    daycareName,
    normalizedName: normalizeDaycareName(daycareName),
    operatorEntityName,
    rawAddress: (row['כתובת המעון'] || '').trim(),
    sanctionDate,
    sanctionText,
  };
}

/**
 * 4. פענוח שורה ממרשם מוסדות החינוך של משרד החינוך (mosdot_edu — גני ילדים גילאי 3–6 ומעונות)
 */
export function parseMoEMosdotEduRow(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const moeSymbol = cleanSymbol(row.SEMEL_MOSAD);
  const displayName = (row.SHEM_MOSAD || '').trim();
  const subKind = (row.TEUR_TAT_SUG_MISGERET || '').trim();
  const status = (row.TEUR_STATUS || '').trim();

  if (!moeSymbol || !displayName || status !== 'פעיל') return null;
  if (subKind !== 'גן ילדים' && subKind !== 'מעון יום') return null;

  const cityInfo = resolveCityCodeAndName(
    row.SEMEL_ISHUV_PNIM,
    row.ISV_SHEM_ISHUV
  );
  if (!cityInfo) return null;

  const coords = itmToWgs84(Number(row.X), Number(row.Y));
  const hasGoodCoords = Boolean(
    coords && isValidIsraelCoordinate(coords.lat, coords.lng)
  );
  const lat = hasGoodCoords ? coords!.lat : (cityInfo.defaultLat ?? 0);
  const lng = hasGoodCoords ? coords!.lng : (cityInfo.defaultLng ?? 0);

  const isKindergarten3to6 = subKind === 'גן ילדים';
  const legalStatus = (row.TEUR_MAMAD || '').trim();
  const isMunicipalPublic = legalStatus === 'רשמי';

  return {
    moeSymbol,
    displayName,
    officialRegistryName: displayName,
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: isKindergarten3to6 ? ['3_6'] : ['0_1', '1_2', '2_3'],
    primaryTrack: isKindergarten3to6
      ? isMunicipalPublic
        ? 'municipal_tzaharon'
        : 'private_full_day'
      : 'private_full_day',
    licensingRegime: isKindergarten3to6
      ? isMunicipalPublic
        ? 'municipal_public'
        : 'schools_law_3_6'
      : 'daycare_law_0_3',
    cityCode: cityInfo.cityCode,
    cityNameHe: cityInfo.cityNameHe,
    fullAddressPublic: cityInfo.cityNameHe,
    lat,
    lng,
    isLocationApproximated: !hasGoodCoords,
    needsGeocoding: !hasGoodCoords,
    licenseStatus: 'active_license',
    isSubsidizedSymbol: false,
    hasActiveStopOrder: false,
    hasOfficialSanction: false,
    primaryOfficialSource: 'moe_mosdot',
    provenance: {
      sourceSystem: 'moe_mosdot',
      externalRecordId: moeSymbol,
      sourceLicense: 'data.gov.il',
      rawStatusText: `${subKind} - ${legalStatus}`,
    },
  };
}

/**
 * 5. פענוח שורה ממאגר מעונות היום, המשפחתונים והצהרונים המוכרים של משרד העבודה (daycare-centers)
 */
export function parseLaborDaycareRow(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const molSymbol = cleanSymbol(row['סמל מעון'] || row.FrameId);
  const displayName = (row['שם מעון'] || row.FrameName || '').trim();
  if (!molSymbol || !displayName) return null;

  const cityInfo = resolveCityCodeAndName(
    row['קוד עיר'] || row.TownCode,
    row['שם עיר'] || row.TownName
  );
  if (!cityInfo) return null;

  const corpId = sanitizeMoEOperatorCorpId(row['ח.פ. ארגון']);
  const orgName = sanitizeOperatorEntityName(
    row['שם ארגון'] || row.OrganizationName,
    corpId
  );

  const typeDesc = (row['תיאור סוג מעון'] || row.FrameTypeDesc || 'מעון').trim();
  const isTzaharon = typeDesc.includes('צהרון');

  const streetRaw = (row['שם רחוב'] || row.Address || '').trim();
  const houseNum = (row['מספר בית'] || '').trim() || null;
  const normStreetCheck = normalizeCityName(streetRaw);
  const normCityCheck = normalizeCityName(cityInfo.cityNameHe);
  let fullAddress = cityInfo.cityNameHe;
  if (streetRaw && normStreetCheck !== normCityCheck) {
    const streetWithNum =
      houseNum && !streetRaw.endsWith(houseNum)
        ? `${streetRaw} ${houseNum}`
        : streetRaw;
    fullAddress = normStreetCheck.includes(normCityCheck)
      ? streetWithNum
      : `${streetWithNum}, ${cityInfo.cityNameHe}`;
  } else if (houseNum) {
    fullAddress = `${cityInfo.cityNameHe} ${houseNum}`;
  }

  const babies = Number(row['תפוסת תינוקות'] || row.NumOfApprovedBabiesPlaces || 0);
  const toddlers = Number(row['תפוסת פעוטות'] || row.NumOfApprovedToddlersPlaces || 0);
  const adults = Number(row['תפוסת בוגרים'] || row.NumOfApprovedAdultsPlaces || 0);
  const totalCap = babies + toddlers + adults;

  const rawPhone = (row['מספר טלפון'] || row.Phone || '').trim();
  const phone =
    rawPhone && rawPhone !== 'אין' && rawPhone !== '000000000' && rawPhone !== 'None'
      ? rawPhone
      : null;

  return {
    molSymbol,
    displayName,
    officialRegistryName: displayName,
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: isTzaharon ? ['3_6'] : ['0_1', '1_2', '2_3'],
    primaryTrack: isTzaharon ? 'municipal_tzaharon' : 'symbol_regulated',
    licensingRegime: isTzaharon ? 'schools_law_3_6' : 'daycare_law_0_3',
    cityCode: cityInfo.cityCode,
    cityNameHe: cityInfo.cityNameHe,
    streetNameHe: streetRaw ? normalizeStreetName(streetRaw) : null,
    houseNumberPublic: houseNum,
    fullAddressPublic: fullAddress,
    lat: cityInfo.defaultLat ?? 0,
    lng: cityInfo.defaultLng ?? 0,
    isLocationApproximated: true,
    needsGeocoding: true,
    operatorEntityName: orgName,
    operatorCorpId: corpId,
    officialPhonePublic: phone,
    officialCapacity: totalCap > 0 ? totalCap : null,
    licenseStatus: 'symbol_recognized',
    isSubsidizedSymbol: true,
    hasActiveStopOrder: false,
    hasOfficialSanction: false,
    primaryOfficialSource: 'mol_daycare',
    provenance: {
      sourceSystem: 'mol_daycare',
      externalRecordId: molSymbol,
      sourceLicense: 'data.gov.il',
      rawStatusText: typeDesc,
    },
  };
}

/**
 * 6. פענוח שורה משכבה 925 ב-GIS עיריית תל אביב-יפו (גני ילדים פרטיים ומוסדות חינוך — D-37)
 */
export function parseTlvGisLayer925Row(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const idEsek = cleanSymbol(row.id_esek || row.OBJECTID);
  const streetRaw = (row.shem_rechov || '').trim();
  const houseNum = (row.ms_bayit || '').trim() || null;
  if (!idEsek || !streetRaw) return null;

  const coords = itmToWgs84(Number(row.x_coord), Number(row.y_coord));
  const hasGoodCoords = Boolean(
    coords && isValidIsraelCoordinate(coords.lat, coords.lng)
  );
  const lat = hasGoodCoords ? coords!.lat : 32.0853;
  const lng = hasGoodCoords ? coords!.lng : 34.7818;

  const corpId = sanitizeMoEOperatorCorpId(row.ms_mezahe_machzik_rashi);
  const holderName = (row.shem_machzik_rashi || '').trim();
  const entityName = sanitizeOperatorEntityName(holderName, corpId);

  const fullAddress = `${streetRaw}${houseNum ? ` ${houseNum}` : ''}, תל אביב - יפו`;
  const displayName =
    holderName && entityName !== 'עוסק יחיד'
      ? holderName.split(' בע"מ')[0].split(' (ע"ר)')[0].trim()
      : `גן ילדים (${streetRaw}${houseNum ? ` ${houseNum}` : ''})`;

  return {
    municipalGisId: `TLV-925-${idEsek}`,
    displayName,
    officialRegistryName: holderName || null,
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: ['0_1', '1_2', '2_3'],
    primaryTrack: 'private_full_day',
    licensingRegime: 'daycare_law_0_3',
    cityCode: 5000,
    cityNameHe: 'תל אביב - יפו',
    streetNameHe: normalizeStreetName(streetRaw),
    houseNumberPublic: houseNum,
    fullAddressPublic: fullAddress,
    lat,
    lng,
    isLocationApproximated: !hasGoodCoords,
    operatorEntityName: entityName,
    operatorCorpId: corpId,
    licenseStatus: 'municipal_verified',
    isSubsidizedSymbol: false,
    hasActiveStopOrder: false,
    hasOfficialSanction: false,
    primaryOfficialSource: 'tlv_gis_925',
    provenance: {
      sourceSystem: 'tlv_gis_925',
      externalRecordId: `TLV-925-${idEsek}`,
      sourceLicense: 'TLV-OpenData',
      rawStatusText: (row.shimush || 'גני ילדים פרטיים').trim(),
    },
  };
}

/**
 * 7. פענוח שורה מחבילת OpenBudget הארצית (all-facilities.csv — כל 256 הרשויות, CC BY-SA 4.0)
 * מפענח את מערך ה-JSON בעמודת official (moe + mol + welfare) ומסנן רעשי רווחה (מועדוניות וכו').
 */
export function parseOpenBudgetFacilityRow(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const facilityKind = (row.facility_kind || '').trim();
  if (facilityKind && facilityKind !== 'education') return null;

  const rawId = (row._id || '').trim();
  if (!rawId) return null;

  let officialArr: Array<Record<string, unknown>> = [];
  if (row.official && row.official.trim().startsWith('[')) {
    try {
      const parsed = JSON.parse(row.official);
      if (Array.isArray(parsed)) officialArr = parsed;
    } catch {
      officialArr = [];
    }
  }

  const moeRec = officialArr.find((o) => o.source === 'moe');
  const molRec = officialArr.find((o) => o.source === 'mol' || o.source === 'labor');
  const welfareRec = officialArr.find((o) => o.source === 'welfare');

  // אם הרשומה מגיעה רק ממשרד הרווחה — מסננים מועדוניות ומרכזי הורים-ילדים
  if (!moeRec && !molRec && welfareRec) {
    if (isExcludedWelfareType(String(welfareRec.facility_type || ''))) {
      return null;
    }
  }

  const rawCity =
    (row.city || '').trim() ||
    String(moeRec?.city || molRec?.city || welfareRec?.city || '').trim();
  const cityInfo = resolveCityCodeAndName(null, rawCity);
  if (!cityInfo) return null;

  const displayName = String(
    moeRec?.name || molRec?.name || welfareRec?.name || ''
  ).trim();
  if (!displayName) return null;

  const moeSymbol = cleanSymbol(moeRec?.symbol ? String(moeRec.symbol) : null);
  const rawMolSym =
    (molRec?.symbol ? String(molRec.symbol) : null) ||
    (moeRec?.mol_symbol ? String(moeRec.mol_symbol).replace(/^mol-/i, '') : null);
  const molSymbol = cleanSymbol(rawMolSym);
  const welfareSymbol = cleanSymbol(
    welfareRec?.symbol ? String(welfareRec.symbol) : null
  );

  const isSubsidized = Boolean(molSymbol);
  const rawLicense = String(moeRec?.license_status || '').trim();
  let licenseStatus: DaycareLicenseStatus = 'municipal_verified';
  if (rawLicense === 'רישיון בתוקף') {
    licenseStatus = isSubsidized ? 'symbol_recognized' : 'active_license';
  } else if (rawLicense === 'בתהליך רישוי') {
    licenseStatus = 'in_licensing_process';
  } else if (isSubsidized) {
    licenseStatus = 'symbol_recognized';
  }

  const fullAddress =
    (row.formatted_address || '').trim() ||
    String(moeRec?.address || molRec?.address || welfareRec?.address || '').trim() ||
    cityInfo.cityNameHe;
  const { streetNameHe, houseNumber } = splitStreetAndHouseNumber(fullAddress);

  // בדיקת תקינות ושפיות קואורדינטות (תופס geocode_suspicious או נקודות מחוץ לישראל)
  const rawLat = Number(row.lat || 0);
  const rawLng = Number(row.lng || 0);
  const suspiciousFlag =
    (row.geocode_suspicious || '').trim().toLowerCase() === 'true';
  let hasGoodCoords =
    !suspiciousFlag &&
    isValidIsraelCoordinate(rawLat, rawLng) &&
    !isTelAvivFallbackCoord(cityInfo.cityCode, rawLat, rawLng);
  if (
    hasGoodCoords &&
    BASELINE_CITY_CODES.has(cityInfo.cityCode) &&
    cityInfo.defaultLat !== null &&
    cityInfo.defaultLng !== null &&
    haversineDistanceMeters(rawLat, rawLng, cityInfo.defaultLat, cityInfo.defaultLng) >
      25000
  ) {
    hasGoodCoords = false;
  }

  const lat = hasGoodCoords ? rawLat : (cityInfo.defaultLat ?? 0);
  const lng = hasGoodCoords ? rawLng : (cityInfo.defaultLng ?? 0);

  const babies = Number(molRec?.total_places_babies || 0);
  const toddlers = Number(molRec?.total_places_toddlers || 0);
  const adults = Number(molRec?.total_places_adults || 0);
  const welfareCap = Number(welfareRec?.capacity || 0);
  const totalCap = babies + toddlers + adults || welfareCap;

  const rawOwner =
    (molRec?.org_name ? String(molRec.org_name) : null) ||
    (moeRec?.owner ? String(moeRec.owner) : null) ||
    (welfareRec?.org ? String(welfareRec.org) : null);

  const rawPhone = String(
    moeRec?.phone || molRec?.phone || welfareRec?.phone || ''
  ).trim();
  const phone =
    rawPhone && rawPhone !== '00' && rawPhone !== '0' && rawPhone !== 'אין'
      ? rawPhone
      : null;

  const deterministicId = computeDeterministicFacilityId(rawId);

  return {
    externalFacilityId: deterministicId,
    obudgetFacilityId: rawId,
    moeSymbol,
    molSymbol,
    welfareSymbol,
    displayName,
    officialRegistryName: displayName,
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: ['0_1', '1_2', '2_3'],
    primaryTrack: isSubsidized
      ? 'symbol_regulated'
      : welfareRec && !moeRec && !molRec
        ? 'rehab_or_welfare'
        : 'private_full_day',
    licensingRegime: 'daycare_law_0_3',
    cityCode: cityInfo.cityCode,
    cityNameHe: cityInfo.cityNameHe,
    streetNameHe: streetNameHe ? normalizeStreetName(streetNameHe) : null,
    houseNumberPublic: houseNumber,
    fullAddressPublic: fullAddress,
    lat,
    lng,
    isLocationApproximated: !hasGoodCoords,
    needsGeocoding: !hasGoodCoords,
    operatorEntityName: sanitizeOperatorEntityName(rawOwner, null),
    operatorCorpId: null,
    officialPhonePublic: phone,
    officialCapacity: totalCap > 0 ? totalCap : null,
    licenseStatus,
    isSubsidizedSymbol: isSubsidized,
    hasActiveStopOrder: false,
    hasOfficialSanction: false,
    primaryOfficialSource: 'obudget',
    provenance: {
      sourceSystem: 'obudget',
      externalRecordId: rawId,
      sourceLicense: 'CC-BY-SA-4.0',
      rawStatusText: rawLicense || undefined,
    },
  };
}

/**
 * 8. פענוח רשומת JSON ישירה מה-API של פורטל ההורים (GetMeonot — גילאי 0–3, עם סינון ת"ז D-23)
 */
export function parseMoEGetMeonotJsonRecord(
  rec: Record<string, unknown>
): CanonicalDaycareCandidate | null {
  const stringRow: Record<string, string> = {};
  for (const [k, v] of Object.entries(rec)) {
    stringRow[k] = v === null || v === undefined ? '' : String(v);
  }
  const parsed = parseMoELicensedDaycareRow(stringRow);
  if (parsed) {
    parsed.needsGeocoding = Boolean(parsed.streetNameHe);
  }
  return parsed;
}

/**
 * 9. פענוח רשומת JSON ישירה מ-API העיצומים הכספיים (GetMeonotWithItzumim)
 */
export function parseMoESanctionJsonRecord(
  rec: Record<string, unknown>
): SanctionRecord | null {
  const daycareName = String(rec.customeR_NAME || '').trim();
  const violation = String(rec.suG_HAHAFARA || rec.teuR_HAHAFARA || '').trim();
  if (!daycareName || !violation) return null;

  const moeSymbol = cleanSymbol(
    rec.semeL_MISGERET_IRGUNIT ? String(rec.semeL_MISGERET_IRGUNIT) : null
  );
  const amount = Number(rec.sacH_HAITZUM_HAKASPI || 0);
  const sanctionText =
    amount > 0 ? `${violation} (עיצום: ₪${amount.toLocaleString()})` : violation;

  const rawDate = String(rec.taricH_HAHAFARA || '').trim();
  const sanctionDate = rawDate ? rawDate.slice(0, 10) : null;
  const rawAddress = [rec.rechov, rec.mispaR_BAYIT, rec.yishuv]
    .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
    .join(' ');

  return {
    moeSymbol,
    daycareName,
    normalizedName: normalizeDaycareName(daycareName),
    operatorEntityName:
      sanitizeOperatorEntityName(
        rec.sheM_BEALIM ? String(rec.sheM_BEALIM) : null,
        null
      ) || 'עוסק יחיד',
    rawAddress,
    sanctionDate,
    sanctionText,
  };
}

/**
 * 10. פענוח שורה ממאגר מסגרות הרווחה (welfare-frames — מעונות יום שיקומיים ורב-תכליתיים בלבד)
 */
export function parseWelfareFrameRow(
  row: Record<string, string>
): CanonicalDaycareCandidate | null {
  const status = (row.Status_des || '').trim();
  if (status && status !== 'פעילה') return null;

  const typeDescr = (row.Type_Descr || '').trim();
  if (
    !typeDescr.includes('מעון') ||
    isExcludedWelfareType(typeDescr)
  ) {
    return null;
  }

  const welfareSymbol = cleanSymbol(row.Misgeret_Id);
  const displayName = (row.Name || '').trim();
  if (!welfareSymbol || !displayName) return null;

  const cityInfo = resolveCityCodeAndName(
    null,
    (row.City_Name || row.Authoritys || '').trim()
  );
  if (!cityInfo) return null;

  const coords = itmToWgs84(Number(row.GisX), Number(row.GisY));
  const hasGoodCoords = Boolean(
    coords && isValidIsraelCoordinate(coords.lat, coords.lng)
  );
  const lat = hasGoodCoords ? coords!.lat : (cityInfo.defaultLat ?? 0);
  const lng = hasGoodCoords ? coords!.lng : (cityInfo.defaultLng ?? 0);

  const addressRaw = (row.Adrees || '').trim();
  const fullAddress = addressRaw
    ? `${addressRaw}, ${cityInfo.cityNameHe}`
    : cityInfo.cityNameHe;
  const { streetNameHe, houseNumber } = splitStreetAndHouseNumber(fullAddress);

  const corpId = sanitizeMoEOperatorCorpId(row.ORGANIZATIONS_BUSINES_NUM);
  const orgRaw = (row.Organization || '').replace(/^0\s*ללא ארגון$/i, '').trim();
  const entityName = sanitizeOperatorEntityName(
    orgRaw || row.Owner_Code_Descr || null,
    corpId
  );

  const rawPhone = (row.Telephone || '').trim();
  const phone =
    rawPhone && rawPhone !== '0' && rawPhone !== '00' ? rawPhone : null;
  const capacity = Number(row.Actual_Capacity || 0);

  return {
    welfareSymbol,
    displayName,
    officialRegistryName: displayName,
    normalizedName: normalizeDaycareName(displayName),
    ageGroupsSupported: ['0_1', '1_2', '2_3'],
    primaryTrack: 'rehab_or_welfare',
    licensingRegime: 'daycare_law_0_3',
    cityCode: cityInfo.cityCode,
    cityNameHe: cityInfo.cityNameHe,
    streetNameHe: streetNameHe ? normalizeStreetName(streetNameHe) : null,
    houseNumberPublic: houseNumber,
    fullAddressPublic: fullAddress,
    lat,
    lng,
    isLocationApproximated: !hasGoodCoords,
    needsGeocoding: !hasGoodCoords,
    operatorEntityName: entityName,
    operatorCorpId: corpId,
    officialPhonePublic: phone,
    officialCapacity: capacity > 0 ? capacity : null,
    licenseStatus: 'active_license',
    isSubsidizedSymbol: true,
    hasActiveStopOrder: false,
    hasOfficialSanction: false,
    primaryOfficialSource: 'welfare',
    provenance: {
      sourceSystem: 'welfare',
      externalRecordId: welfareSymbol,
      sourceLicense: 'data.gov.il',
      rawStatusText: typeDescr,
    },
  };
}

export interface TlvGis624EnrichmentRecord {
  externalRecordId: string;
  semel: string | null;
  name: string;
  normalizedName: string;
  streetNameHe: string | null;
  houseNumberPublic: string | null;
  neighborhoodHe: string | null;
  officialPhonePublic: string | null;
  officialCapacity: number | null;
  officialShelterStatus: 'yes' | 'no' | 'unknown';
  provenance: ExternalSourceProvenance;
}

/**
 * 11. פענוח רשומה משכבה 624 ב-GIS עיריית תל אביב-יפו (מעונות מוכרים לגיל הרך — העשרת ממ"ד רשמי וקיבולת למסגרות מצטלבות בלבד)
 * מסנן לחלוטין שמות מנהלות (name_mang) וטלפונים אישיים (05x) של משפחתונים ביתיים (Zero-PII — D-23).
 */
export function parseTlvGisLayer624Feature(
  featureOrAttrs: Record<string, unknown>
): TlvGis624EnrichmentRecord | null {
  const attrs =
    featureOrAttrs.attributes &&
    typeof featureOrAttrs.attributes === 'object'
      ? (featureOrAttrs.attributes as Record<string, unknown>)
      : featureOrAttrs;

  const rawId = cleanSymbol(
    attrs.UniqueId
      ? String(attrs.UniqueId)
      : attrs.OBJECTID !== undefined && attrs.OBJECTID !== null
        ? String(attrs.OBJECTID)
        : null
  );
  const name = String(attrs.name || '').trim();
  if (!rawId || !name) return null;

  const semel = cleanSymbol(
    attrs.semel !== undefined && attrs.semel !== null
      ? String(attrs.semel)
      : null
  );
  const typeStr = String(attrs.type || '').trim();
  const isHomeMishpachton = typeStr.includes('משפחתון');

  const rawAddress = String(attrs.address || '').trim();
  const { streetNameHe, houseNumber } = rawAddress
    ? splitStreetAndHouseNumber(`${rawAddress}, תל אביב - יפו`)
    : { streetNameHe: null, houseNumber: null };

  const neighborhoodRaw = String(attrs.neighborhood || '').trim();
  const neighborhoodHe = neighborhoodRaw || null;

  const rawPhone = String(attrs.phone_number || '').trim();
  const digitsOnly = rawPhone.replace(/\D/g, '');
  const isPersonalMobile = /^05\d/.test(digitsOnly);
  const officialPhonePublic =
    rawPhone &&
    rawPhone !== '0' &&
    rawPhone !== '00' &&
    rawPhone !== 'אין' &&
    !(isHomeMishpachton && isPersonalMobile)
      ? rawPhone
      : null;

  const capNum = Number(attrs.potential_ichlus || 0);
  const officialCapacity = Number.isFinite(capNum) && capNum > 0 ? capNum : null;

  const rawMmd = String(attrs.mmd || '').trim();
  let officialShelterStatus: 'yes' | 'no' | 'unknown' = 'unknown';
  if (rawMmd === 'קיים' || rawMmd.startsWith('קיים מקלט')) {
    officialShelterStatus = 'yes';
  } else if (rawMmd === 'לא קיים' || rawMmd === 'אין') {
    officialShelterStatus = 'no';
  }

  const externalRecordId = `TLV-624-${rawId}`;
  return {
    externalRecordId,
    semel,
    name,
    normalizedName: normalizeDaycareName(name),
    streetNameHe: streetNameHe ? normalizeStreetName(streetNameHe) : null,
    houseNumberPublic: houseNumber,
    neighborhoodHe,
    officialPhonePublic,
    officialCapacity,
    officialShelterStatus,
    provenance: {
      sourceSystem: 'tlv_gis_624',
      externalRecordId,
      sourceLicense: 'TLV-OpenData',
      rawStatusText: [typeStr, rawMmd ? `ממ"ד: ${rawMmd}` : '']
        .filter(Boolean)
        .join(' · '),
    },
  };
}
