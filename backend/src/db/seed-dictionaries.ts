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
  // תשפ"ז (2027) — מעונות סמל (תעריף מלא דרגה 12 במלכ"ר, מאומת מול gov.il) וצהרוני ניצנים
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '0_1',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 3701,
    officialOrderRef:
      'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ז — מלכ"ר דרגה 12',
    sourceUrl: 'https://daycareeligibilitysimulator.labor.gov.il/',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '1_2',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2866,
    officialOrderRef:
      'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ז — מלכ"ר דרגה 12',
    sourceUrl: 'https://daycareeligibilitysimulator.labor.gov.il/',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'symbol_regulated',
    ageGroup: '2_3',
    socioClusterMin: 1,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 2511,
    officialOrderRef:
      'צו פיקוח על מחירי מצרכים ושירותים (שכר לימוד במעונות יום), תשפ"ז — מלכ"ר דרגה 12',
    sourceUrl: 'https://daycareeligibilitysimulator.labor.gov.il/',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'municipal_tzaharon',
    ageGroup: '3_6',
    socioClusterMin: 1,
    socioClusterMax: 3,
    monthlyMaxPriceNis: 130,
    officialOrderRef:
      'מתווה ניצנים לצהרונים בגני ילדים (אשכולות 1–3), משרד החינוך תשפ"ז',
    sourceUrl:
      'https://parents.education.gov.il/prhnet/gov-education/afterschool-program',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'municipal_tzaharon',
    ageGroup: '3_6',
    socioClusterMin: 4,
    socioClusterMax: 5,
    monthlyMaxPriceNis: 350,
    officialOrderRef:
      'מתווה ניצנים לצהרונים בגני ילדים (אשכולות 4–5), משרד החינוך תשפ"ז',
    sourceUrl:
      'https://parents.education.gov.il/prhnet/gov-education/afterschool-program',
  },
  {
    schoolYear: 2027,
    schoolYearLabel: 'תשפ"ז (2026–2027)',
    frameworkTrack: 'municipal_tzaharon',
    ageGroup: '3_6',
    socioClusterMin: 6,
    socioClusterMax: 10,
    monthlyMaxPriceNis: 935,
    officialOrderRef:
      'תקרת פיקוח לצהרון עירוני בגני ילדים (אשכולות 6–10), משרד החינוך תשפ"ז',
    sourceUrl:
      'https://parents.education.gov.il/prhnet/gov-education/afterschool-program',
  },
];

export interface RegulatedBenchmarkInfoDto {
  school_year: number;
  school_year_label: string;
  kind: 'symbol_regulated' | 'municipal_kindergarten' | 'private_reference';
  title_he: string;
  subtitle_he: string;
  source_url: string;
  source_label_he: string;
  symbol_tiers?: {
    age_group: '0_1' | '1_2' | '2_3';
    label_he: string;
    monthly_max_nis: number;
  }[];
  municipal_info?: {
    morning_label_he: string;
    tzaharon_label_he: string;
    tzaharon_range_he: string;
    socio_cluster: number | null;
  };
  private_gap?: {
    matched_age_group: '0_1' | '1_2' | '2_3';
    matched_age_label_he: string;
    regulated_monthly_nis: number;
    monthly_diff_nis: number;
    annual_diff_nis: number;
  } | null;
}

export function getSymbolBenchmarkPrice(
  schoolYear: number,
  ageGroup: '0_1' | '1_2' | '2_3' = '1_2'
): number {
  const exact = BASELINE_REGULATED_BENCHMARKS.find(
    (b) =>
      b.schoolYear === schoolYear &&
      b.frameworkTrack === 'symbol_regulated' &&
      b.ageGroup === ageGroup
  );
  if (exact) return exact.monthlyMaxPriceNis;
  const fallbackLatest = [...BASELINE_REGULATED_BENCHMARKS]
    .filter((b) => b.frameworkTrack === 'symbol_regulated' && b.ageGroup === ageGroup)
    .sort((a, b) => b.schoolYear - a.schoolYear)[0];
  return fallbackLatest?.monthlyMaxPriceNis ?? 2866;
}

export function buildDaycareRegulatedBenchmarkInfo(params: {
  schoolYear: number;
  isSubsidizedSymbol: boolean;
  primaryTrack: string;
  licensingRegime: string;
  socioEconomicCluster: number | null;
  targetAgeGroup?: string | null;
  targetPriceNis?: number | null;
}): RegulatedBenchmarkInfoDto | null {
  const availableYears = Array.from(
    new Set(
      BASELINE_REGULATED_BENCHMARKS.filter(
        (b) => b.frameworkTrack === 'symbol_regulated'
      ).map((b) => b.schoolYear)
    )
  ).sort((a, b) => b - a);
  const resolvedYear = availableYears.includes(params.schoolYear)
    ? params.schoolYear
    : availableYears[0] ?? 2027;
  const yearLabel =
    BASELINE_REGULATED_BENCHMARKS.find((b) => b.schoolYear === resolvedYear)
      ?.schoolYearLabel ?? `תשפ"ז (2026–2027)`;

  const laborUrl = 'https://daycareeligibilitysimulator.labor.gov.il/';
  const moeUrl =
    'https://parents.education.gov.il/gov-education/vacations-camps-leisure/nitzanim';

  if (params.isSubsidizedSymbol || params.primaryTrack === 'symbol_regulated') {
    const tiers: NonNullable<RegulatedBenchmarkInfoDto['symbol_tiers']> = [
      {
        age_group: '0_1',
        label_he: 'תינוקות (עד 15 חוד׳)',
        monthly_max_nis: getSymbolBenchmarkPrice(resolvedYear, '0_1'),
      },
      {
        age_group: '1_2',
        label_he: 'פעוטות (15–24 חוד׳)',
        monthly_max_nis: getSymbolBenchmarkPrice(resolvedYear, '1_2'),
      },
      {
        age_group: '2_3',
        label_he: 'בוגרים (24–36 חוד׳)',
        monthly_max_nis: getSymbolBenchmarkPrice(resolvedYear, '2_3'),
      },
    ];
    return {
      school_year: resolvedYear,
      school_year_label: yearLabel,
      kind: 'symbol_regulated',
      title_he: `תעריף מפוקח רשמי (${yearLabel.split(' ')[0]}, לפני סבסוד)`,
      subtitle_he: 'לזכאים נקבעת דרגת סבסוד.',
      source_url: laborUrl,
      source_label_he: 'שכר הלימוד והסימולטור',
      symbol_tiers: tiers,
    };
  }

  if (
    params.licensingRegime === 'moe_3_6_official' ||
    params.primaryTrack === 'municipal_tzaharon'
  ) {
    const cluster = params.socioEconomicCluster;
    let tzaharonRangeHe = '50–935 ₪ לחודש';
    let tzaharonLabelHe = 'צהרון עירוני / ניצנים';
    if (cluster !== null && cluster >= 1 && cluster <= 3) {
      tzaharonRangeHe = 'כ-50–130 ₪ לחודש';
      tzaharonLabelHe = 'צהרון "ניצנים"';
    } else if (cluster !== null && cluster >= 4 && cluster <= 5) {
      tzaharonRangeHe = 'כ-150–350 ₪ לחודש';
      tzaharonLabelHe = 'צהרון "ניצנים"';
    } else if (cluster !== null && cluster >= 6 && cluster <= 10) {
      tzaharonRangeHe = 'עד כ-935 ₪ לחודש';
      tzaharonLabelHe = 'צהרון עירוני';
    }
    return {
      school_year: resolvedYear,
      school_year_label: yearLabel,
      kind: 'municipal_kindergarten',
      title_he: `תעריף רשמי לגן עירייה (${yearLabel.split(' ')[0]})`,
      subtitle_he:
        'המחיר בפועל עשוי לכלול תשלומי הורים מאושרים או תעריף צהרון עירוני.',
      source_url: moeUrl,
      source_label_he: 'מתווה ניצנים',
      municipal_info: {
        morning_label_he: 'בוקר (07:30–14:00): חינם',
        tzaharon_label_he: tzaharonLabelHe,
        tzaharon_range_he: tzaharonRangeHe,
        socio_cluster: cluster,
      },
    };
  }

  // גן פרטי 0–3 — מחזירים השוואה מול תעריף מעון סמל רק אם קיים מחיר מדווח מהורים
  if (params.targetPriceNis !== null && params.targetPriceNis !== undefined) {
    const matchedAge: '0_1' | '1_2' | '2_3' =
      params.targetAgeGroup === '0_1' ||
      params.targetAgeGroup === '1_2' ||
      params.targetAgeGroup === '2_3'
        ? params.targetAgeGroup
        : '1_2';
    const ageLabelMap: Record<'0_1' | '1_2' | '2_3', string> = {
      '0_1': 'תינוקות (0–1)',
      '1_2': 'פעוטות (1–2)',
      '2_3': 'בוגרים (2–3)',
    };
    const regMonthly = getSymbolBenchmarkPrice(resolvedYear, matchedAge);
    const monthlyDiff = params.targetPriceNis - regMonthly;
    return {
      school_year: resolvedYear,
      school_year_label: yearLabel,
      kind: 'private_reference',
      title_he: 'השוואה לתעריף מעון סמל מפוקח',
      subtitle_he: `מול תעריף מלא (דרגה 12, מלכ"ר) לגילאי ${ageLabelMap[matchedAge]} בשנת ${yearLabel.split(' ')[0]}`,
      source_url: laborUrl,
      source_label_he: 'צו שכר לימוד במעונות יום — משרד העבודה',
      private_gap: {
        matched_age_group: matchedAge,
        matched_age_label_he: ageLabelMap[matchedAge],
        regulated_monthly_nis: regMonthly,
        monthly_diff_nis: monthlyDiff,
        annual_diff_nis: monthlyDiff * 12,
      },
    };
  }

  return null;
}

export interface NeighborhoodSeedRecord {
  cityCode: number;
  cityNameHe: string;
  neighborhoodNameHe: string;
  lat: number;
  lng: number;
}

export const BASELINE_ISRAEL_NEIGHBORHOODS: NeighborhoodSeedRecord[] = [
  // תל אביב - יפו
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'פלורנטין', lat: 32.0562, lng: 34.7695 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'רמת אביב', lat: 32.1132, lng: 34.7985 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'הצפון הישן', lat: 32.0895, lng: 34.7775 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'הצפון החדש', lat: 32.0885, lng: 34.7905 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'לב תל אביב', lat: 32.0715, lng: 34.7745 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'נווה צדק', lat: 32.0608, lng: 34.7652 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'יד אליהו', lat: 32.0598, lng: 34.8012 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'נחלת יצחק', lat: 32.0748, lng: 34.7995 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'בבלי', lat: 32.0955, lng: 34.7975 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'רמת החייל', lat: 32.1095, lng: 34.8385 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'צהלה', lat: 32.1215, lng: 34.8325 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'שפירא', lat: 32.0512, lng: 34.7775 },
  { cityCode: 5000, cityNameHe: 'תל אביב - יפו', neighborhoodNameHe: 'כוכב הצפון', lat: 32.1035, lng: 34.7875 },
  // נתניה
  { cityCode: 7400, cityNameHe: 'נתניה', neighborhoodNameHe: 'קרית השרון', lat: 32.3025, lng: 34.8785 },
  { cityCode: 7400, cityNameHe: 'נתניה', neighborhoodNameHe: 'עיר ימים', lat: 32.2805, lng: 34.8415 },
  { cityCode: 7400, cityNameHe: 'נתניה', neighborhoodNameHe: 'אגמים', lat: 32.2885, lng: 34.8555 },
  { cityCode: 7400, cityNameHe: 'נתניה', neighborhoodNameHe: 'רמת פולג', lat: 32.2735, lng: 34.8465 },
  // ירושלים
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'רחביה', lat: 31.7745, lng: 35.2125 },
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'בקעה', lat: 31.7585, lng: 35.2195 },
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'קטמון', lat: 31.7615, lng: 35.2055 },
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'תלפיות', lat: 31.7485, lng: 35.2165 },
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'פסגת זאב', lat: 31.8255, lng: 35.2425 },
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'רמות', lat: 31.8125, lng: 35.1955 },
  { cityCode: 3000, cityNameHe: 'ירושלים', neighborhoodNameHe: 'גילה', lat: 31.7325, lng: 35.1885 },
  // חיפה
  { cityCode: 4000, cityNameHe: 'חיפה', neighborhoodNameHe: 'נווה שאנן', lat: 32.7855, lng: 35.0165 },
  { cityCode: 4000, cityNameHe: 'חיפה', neighborhoodNameHe: 'אחוזה', lat: 32.7845, lng: 34.9855 },
  { cityCode: 4000, cityNameHe: 'חיפה', neighborhoodNameHe: 'הדר הכרמל', lat: 32.8085, lng: 34.9965 },
  { cityCode: 4000, cityNameHe: 'חיפה', neighborhoodNameHe: 'קריית חיים', lat: 32.8255, lng: 35.0645 },
  // פתח תקווה, ראשון לציון, באר שבע, רמת גן, רחובות
  { cityCode: 7900, cityNameHe: 'פתח תקווה', neighborhoodNameHe: 'אם המושבות', lat: 32.1045, lng: 34.8785 },
  { cityCode: 7900, cityNameHe: 'פתח תקווה', neighborhoodNameHe: 'כפר גנים', lat: 32.0765, lng: 34.8755 },
  { cityCode: 8300, cityNameHe: 'ראשון לציון', neighborhoodNameHe: 'נחלת יהודה', lat: 31.9785, lng: 34.8125 },
  { cityCode: 9000, cityNameHe: 'באר שבע', neighborhoodNameHe: 'רמות', lat: 31.2785, lng: 34.8085 },
  { cityCode: 8600, cityNameHe: 'רמת גן', neighborhoodNameHe: 'מרום נווה', lat: 32.0695, lng: 34.8285 },
  { cityCode: 8400, cityNameHe: 'רחובות', neighborhoodNameHe: 'רחובות ההולנדית', lat: 31.8945, lng: 34.7915 },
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

  for (const n of BASELINE_ISRAEL_NEIGHBORHOODS) {
    const norm = normalizeCityName(n.neighborhoodNameHe);
    try {
      await client.query(
        `
        INSERT INTO public.neighborhoods (
          city_code, neighborhood_name_he, neighborhood_name_norm, geom_centroid
        ) VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326))
        ON CONFLICT (city_code, neighborhood_name_norm) DO UPDATE SET
          geom_centroid = COALESCE(public.neighborhoods.geom_centroid, EXCLUDED.geom_centroid)
        `,
        [n.cityCode, n.neighborhoodNameHe, norm, n.lng, n.lat]
      );
    } catch {
      // ignore if migration 011 hasn't run yet
    }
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
