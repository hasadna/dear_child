import {
  BASELINE_REGULATED_BENCHMARKS,
  getSymbolBenchmarkPrice,
} from '../db/seed-dictionaries.js';
import { formatSchoolYearLabel } from '../services/regulatory-formatter.js';
import { getActiveSchoolYear } from '../utils/school-years.js';
import { ETL_USER_AGENT } from './live-source-fetchers.js';

export const OFFICIAL_LABOR_TUITION_URL =
  'https://www.gov.il/he/departments/guides/daycare_tuition_fees';

export type BenchmarkVerificationStatus =
  | 'ok'
  | 'drift_detected'
  | 'upcoming_year_missing'
  | 'stale_year'
  | 'fetch_unavailable';

export interface BenchmarkVerificationReport {
  checked_at: string;
  active_school_year: number;
  active_school_year_label: string;
  status: BenchmarkVerificationStatus;
  needs_attention: boolean;
  message_he: string;
  source_url: string;
  stored_symbol_tiers: {
    '0_1': number;
    '1_2': number;
    '2_3': number;
  };
  detected_on_gov_il?: {
    matched_stored_numbers: boolean;
    newer_year_detected_he: string | null;
  };
}

const HEBREW_SCHOOL_YEAR_TAGS: Record<number, string[]> = {
  2026: ['תשפ"ו', 'תשפ״ו', 'תשפו'],
  2027: ['תשפ"ז', 'תשפ״ז', 'תשפז'],
  2028: ['תשפ"ח', 'תשפ״ח', 'תשפח'],
  2029: ['תשפ"ט', 'תשפ״ט', 'תשפט'],
  2030: ['תש"ץ', 'תש״ץ', 'תשצ'],
};

function hasAllSymbolTiersForYear(schoolYear: number): boolean {
  const ageGroups: Array<'0_1' | '1_2' | '2_3'> = ['0_1', '1_2', '2_3'];
  return ageGroups.every((ag) =>
    BASELINE_REGULATED_BENCHMARKS.some(
      (b) =>
        b.schoolYear === schoolYear &&
        b.frameworkTrack === 'symbol_regulated' &&
        b.ageGroup === ag &&
        b.monthlyMaxPriceNis > 0
    )
  );
}

/**
 * בדיקת עדכניות דטרמיניסטית (ללא קריאת רשת): מוודאת שיש תעריפים לשנת הלימודים הפעילה
 * ומתריעה מראש (מאי–אוגוסט) אם תעריפי השנה הבאה טרם הוזנו.
 */
export function checkBenchmarkFreshness(
  now: Date = new Date()
): BenchmarkVerificationReport {
  const activeYear = getActiveSchoolYear(now);
  const activeLabel = formatSchoolYearLabel(activeYear);
  const storedTiers = {
    '0_1': getSymbolBenchmarkPrice(activeYear, '0_1'),
    '1_2': getSymbolBenchmarkPrice(activeYear, '1_2'),
    '2_3': getSymbolBenchmarkPrice(activeYear, '2_3'),
  };
  const checkedAt = now.toISOString();

  if (!hasAllSymbolTiersForYear(activeYear)) {
    return {
      checked_at: checkedAt,
      active_school_year: activeYear,
      active_school_year_label: activeLabel,
      status: 'stale_year',
      needs_attention: true,
      message_he: `חסרים תעריפי מעון סמל מאומתים לשנת הלימודים הפעילה ${activeLabel}. יש לעדכן את seed-dictionaries.ts מול צו משרד העבודה.`,
      source_url: OFFICIAL_LABOR_TUITION_URL,
      stored_symbol_tiers: storedTiers,
    };
  }

  // חודשים מאי–אוגוסט (4..7 ב-JS): תקופת ההיערכות לשנת הלימודים הבאה
  const monthIdx = now.getMonth();
  const nextYear = activeYear + 1;
  if (monthIdx >= 4 && monthIdx <= 7 && !hasAllSymbolTiersForYear(nextYear)) {
    const nextLabel = formatSchoolYearLabel(nextYear);
    return {
      checked_at: checkedAt,
      active_school_year: activeYear,
      active_school_year_label: activeLabel,
      status: 'upcoming_year_missing',
      needs_attention: true,
      message_he: `שנת הלימודים ${nextLabel} מתקרבת וטרם הוזנו תעריפי מעון סמל לשנה זו. מומלץ לבדוק פרסום צו עדכני באתר משרד העבודה.`,
      source_url: OFFICIAL_LABOR_TUITION_URL,
      stored_symbol_tiers: storedTiers,
    };
  }

  return {
    checked_at: checkedAt,
    active_school_year: activeYear,
    active_school_year_label: activeLabel,
    status: 'ok',
    needs_attention: false,
    message_he: `תעריפי מעון סמל לשנת ${activeLabel} מעודכנים (${storedTiers['0_1'].toLocaleString('he-IL')} / ${storedTiers['1_2'].toLocaleString('he-IL')} / ${storedTiers['2_3'].toLocaleString('he-IL')} ₪).`,
    source_url: OFFICIAL_LABOR_TUITION_URL,
    stored_symbol_tiers: storedTiers,
  };
}

/**
 * מנתח HTML/טקסט של דף התעריפים הרשמי ב-gov.il ומזהה האם המספרים השמורים אצלנו
 * תואמים לפרסום הרשמי או שפורסמה שנת לימודים חדשה / תעריף מעודכן.
 */
export function evaluateGovIlTuitionHtml(
  html: string,
  baseReport: BenchmarkVerificationReport
): BenchmarkVerificationReport {
  const plain = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
  const compactNumbers = plain.replace(/,/g, '');

  const nextYear = baseReport.active_school_year + 1;
  const nextTags = HEBREW_SCHOOL_YEAR_TAGS[nextYear] ?? [];
  const newerYearDetectedHe =
    nextTags.find((tag) => plain.includes(tag)) ?? null;

  const { '0_1': t01, '1_2': t12, '2_3': t23 } = baseReport.stored_symbol_tiers;
  const has01 = compactNumbers.includes(String(t01));
  const has12 = compactNumbers.includes(String(t12));
  const has23 = compactNumbers.includes(String(t23));
  const matchedStoredNumbers = has01 && has12 && has23;

  if (newerYearDetectedHe && !hasAllSymbolTiersForYear(nextYear)) {
    return {
      ...baseReport,
      status: 'drift_detected',
      needs_attention: true,
      message_he: `זוהה פרסום לשנת הלימודים החדשה (${newerYearDetectedHe}) באתר משרד העבודה! יש לאמת ולעדכן את התעריפים ב-seed-dictionaries.ts.`,
      detected_on_gov_il: {
        matched_stored_numbers: matchedStoredNumbers,
        newer_year_detected_he: newerYearDetectedHe,
      },
    };
  }

  // אם הדף מכיל לפחות תג שנת לימודים מוכרת (כלומר הדף אכן נטען ולא דף חסימה/CAPTCHA) אבל המספרים שונים
  const activeTags = HEBREW_SCHOOL_YEAR_TAGS[baseReport.active_school_year] ?? [];
  const pageMentionsTuition =
    plain.includes('שכר לימוד') ||
    plain.includes('מעונות יום') ||
    activeTags.some((tag) => plain.includes(tag));

  if (pageMentionsTuition && !matchedStoredNumbers) {
    return {
      ...baseReport,
      status: 'drift_detected',
      needs_attention: true,
      message_he: `זוהה שינוי אפשרי בטבלת שכר הלימוד באתר משרד העבודה (המספרים השמורים ${t01}/${t12}/${t23} ₪ לא זוהו במלואם בדף הרשמי). מומלץ לבדוק ולאמת.`,
      detected_on_gov_il: {
        matched_stored_numbers: false,
        newer_year_detected_he: newerYearDetectedHe,
      },
    };
  }

  if (!pageMentionsTuition) {
    return {
      ...baseReport,
      status: baseReport.needs_attention ? baseReport.status : 'fetch_unavailable',
      message_he: baseReport.needs_attention
        ? baseReport.message_he
        : `בדיקה מקומית תקינה לשנת ${baseReport.active_school_year_label} (דף gov.il לא החזיר תוכן טבלה ישיר לקריאה אוטומטית).`,
      detected_on_gov_il: {
        matched_stored_numbers: false,
        newer_year_detected_he: null,
      },
    };
  }

  return {
    ...baseReport,
    status: baseReport.needs_attention ? baseReport.status : 'ok',
    message_he: baseReport.needs_attention
      ? baseReport.message_he
      : `אומת אוטומטית מול gov.il לשנת ${baseReport.active_school_year_label}: ${t01.toLocaleString('he-IL')} / ${t12.toLocaleString('he-IL')} / ${t23.toLocaleString('he-IL')} ₪.`,
    detected_on_gov_il: {
      matched_stored_numbers: true,
      newer_year_detected_he: newerYearDetectedHe,
    },
  };
}

/**
 * מריץ אימות חי מול gov.il עם Circuit Breaker (לעולם לא מפיל את ה-ETL אם gov.il חוסם/איטי)
 */
export async function verifyOfficialBenchmarksLive(options: {
  fetchImpl?: typeof fetch;
  now?: Date;
  timeoutMs?: number;
} = {}): Promise<BenchmarkVerificationReport> {
  const now = options.now ?? new Date();
  const baseReport = checkBenchmarkFreshness(now);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(OFFICIAL_LABOR_TUITION_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent': ETL_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,*/*',
      },
    });
    if (!res.ok) {
      return {
        ...baseReport,
        status: baseReport.needs_attention ? baseReport.status : 'fetch_unavailable',
        message_he: baseReport.needs_attention
          ? baseReport.message_he
          : `בדיקה מקומית תקינה לשנת ${baseReport.active_school_year_label} (לא ניתן למשוך אוטומטית את דף gov.il — HTTP ${res.status}).`,
      };
    }
    const html = await res.text();
    return evaluateGovIlTuitionHtml(html, baseReport);
  } catch {
    return {
      ...baseReport,
      status: baseReport.needs_attention ? baseReport.status : 'fetch_unavailable',
      message_he: baseReport.needs_attention
        ? baseReport.message_he
        : `בדיקה מקומית תקינה לשנת ${baseReport.active_school_year_label} (לא ניתן למשוך אוטומטית את דף gov.il כרגע).`,
    };
  } finally {
    clearTimeout(timer);
  }
}
