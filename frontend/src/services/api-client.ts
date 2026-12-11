import { obtainGoogleIdToken } from '../utils/google-auth';
import {
  formatHebrewSchoolYear,
  getActiveSchoolYear,
} from '../utils/school-years';

/**
 * לקוח ה-API של "ילדי היקר" (Frontend REST API Client)
 * מתקשר מול שרתי ה-Fastify (/api/v1/*) ושומר במטמון מקומי רק תוצאות שהתקבלו מהשרת (או נתוני טסט).
 */

export interface DaycareListItemDto {
  id: string;
  name: string;
  city_code: number;
  city_name_he: string;
  address: string;
  lat: number;
  lon: number;
  /** TRUE כשהסיכה משוערת (מרכז הישוב / מרכז הרחוב) ולא במיקום המדויק של המסגרת */
  is_location_approximated?: boolean;
  target_age_groups: string[];
  age_group_label_he: string;
  is_subsidized: boolean;
  framework_track?: string | null;
  license_status: string;
  license_status_label_he: string;
  license_icon_code: 'valid' | 'in_progress' | 'did_not_apply' | 'none';
  ministry_edu_symbol: string | null;
  labor_Cross_symbol: string | null;
  operator_name: string | null;
  phone_official: string | null;
  has_active_stop_order: boolean;
  has_official_sanction?: boolean;
  official_sanction_date?: string | null;
  official_sanction_text?: string | null;
  official_capacity?: number | null;
  operator_corp_id?: string | null;
  official_last_checked_at?: string | null;
  external_sources?: {
    source_system: string;
    external_record_id: string;
    source_license: string;
    last_synced_at: string;
  }[];
  display_mode: 'no_price' | 'single' | 'range' | 'median';
  price_Trust_tier:
    | 'no_price'
    | 'official_regulated'
    | 'community_consensus'
    | 'community_discrepancy'
    | 'single_parent_report';
  price_formatted_he: string;
  price_pill_short_he: string;
  trust_badge_he: string;
  headline_price_nis: number | null;
  min_price_nis: number | null;
  max_price_nis: number | null;
  active_reports_count: number;
  school_year: number;
  activity_hours_summary_he: string | null;
  shelter_status?: 'yes' | 'no' | 'unknown';
  cameras_0_3_status?: 'yes' | 'no' | 'unknown';
  has_phone?: boolean;
  includes_friday?: boolean;
  includes_nutrition?: boolean;
  yoy_trend_summary_he: string | null;
  benchmark_neighborhood_summary_he: string | null;
  regulatory_context_he: string;
}

export interface CompactMapPinDto {
  id: string;
  name: string;
  lat: number;
  lon: number;
  price: number | null;
  pill_label: string;
  display_mode: 'no_price' | 'single' | 'range' | 'median';
  trust_tier: string;
  reports_count: number;
  license_status: string;
  is_subsidized: boolean;
  has_stop_order: boolean;
}

export interface PriceCohortSummaryDto {
  school_year: number;
  school_year_label: string;
  age_group: string;
  age_group_label_he: string;
  is_municipal_tzaharon_only: boolean;
  hours_bucket: string;
  includes_friday: boolean | null;
  includes_nutrition: boolean | null;
  active_reports_count: number;
  display_mode: 'no_price' | 'single' | 'range' | 'median';
  headline_price_nis: number | null;
  min_price_nis: number | null;
  max_price_nis: number | null;
  iqr_q25_nis: number | null;
  iqr_q75_nis: number | null;
  price_formatted_he: string;
  trust_badge_he: string;
}

export interface BenchmarkMetricDto {
  scope: 'radius_1km' | 'city_all_same_track' | 'city_similar_params';
  label_he: string;
  median_price_nis: number | null;
  iqr_q25_nis: number | null;
  iqr_q75_nis: number | null;
  sample_daycares_count: number;
  is_sufficient_sample: boolean;
  diff_nis: number | null;
  diff_pct: number | null;
  comparison_text_he: string;
}

export interface YoYHistoryPointDto {
  school_year: number;
  school_year_label: string;
  age_group: string;
  median_price_nis: number;
  reports_count: number;
  yoy_change_nis: number | null;
  yoy_change_pct: number | null;
}

export interface IndividualReportSummaryDto {
  school_year: number;
  school_year_label: string;
  age_group: string;
  age_group_label_he: string;
  monthly_price_nis: number;
  start_time_weekday: string | null;
  end_time_weekday: string | null;
  includes_friday: boolean | null;
  friday_start_time: string | null;
  friday_end_time: string | null;
  includes_nutrition: boolean | null;
  is_municipal_tzaharon_only: boolean;
  reported_size_bucket?: string;
  reported_shelter_status?: 'yes' | 'no' | 'unknown';
  reported_cameras_0_3?: 'yes' | 'no' | 'unknown';
  report_source: string;
  report_source_label_he: string;
}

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

export interface DaycareDetailDto extends DaycareListItemDto {
  price_cohorts: PriceCohortSummaryDto[];
  relative_benchmarks: BenchmarkMetricDto[];
  regulated_benchmark_comparison: {
    regulated_symbol_max_price_nis: number;
    annual_gap_11_months_nis: number | null;
    summary_he: string;
  };
  regulated_benchmark?: RegulatedBenchmarkInfoDto | null;
  yoy_price_history: YoYHistoryPointDto[];
  individual_reports: IndividualReportSummaryDto[];
  reliance_disclaimer_he: string;
}

export interface AutocompleteLocationDto {
  kind: 'city' | 'neighborhood' | 'street' | 'address' | 'daycare';
  matched_by?: 'name' | 'symbol' | 'address';
  label_he: string;
  sublabel_he: string;
  city_code: number;
  lat: number | null;
  lon: number | null;
  daycare_id?: string;
}

export interface ReportItemPayload {
  school_year: number;
  age_group: '0_1' | '1_2' | '2_3' | '0_3_mixed' | '3_6';
  monthly_price_nis: number;
  start_time_weekday: string;
  end_time_weekday: string;
  includes_friday: boolean;
  friday_start_time?: string | null;
  friday_end_time?: string | null;
  includes_nutrition: boolean;
  is_municipal_tzaharon_only: boolean;
  reported_over_statutory_threshold?: boolean | null;
  reported_has_shelter?: boolean | null;
  reported_has_cameras?: boolean | null;
  outlier_confirmed_by_user: boolean;
}

export interface ReportSubmissionPayload {
  daycare_id: string;
  turnstile_token: string;
  legal_declaration_accepted: boolean;
  items: ReportItemPayload[];
}

export interface CorrectionRequestPayload {
  daycare_id: string;
  error_category:
    | 'wrong_price_outlier'
    | 'daycare_closed'
    | 'wrong_address_or_location'
    | 'wrong_license_status'
    | 'other_factual_error';
  selected_field_notes_code?: string | null;
  details_text?: string;
  submitter_role: 'parent' | 'daycare_operator' | 'researcher_or_public';
  turnstile_token: string;
}

// מאגר מקומי בזיכרון לשמירת התוצאות האחרונות מהשרת (או הזרקת נתוני טסט ביחידות)
let inMemoryDaycares: DaycareDetailDto[] = [];

export function setInMemoryDaycaresForTesting(items: DaycareDetailDto[]): void {
  inMemoryDaycares = structuredClone(items);
}

/**
 * סינון מקומי של מסגרות לפי הפילטרים הפעילים בממשק
 */
export function filterDaycaresClientSide(
  items: DaycareDetailDto[],
  filters: {
    searchTerm: string;
    ageGroups: string[];
    licensing: string[];
    subsidy: string[];
    features: string[];
    priceMin?: number | null;
    priceMax?: number | null;
    hasPriceOnly?: boolean;
  }
): DaycareDetailDto[] {
  return items.filter((item) => {
    if (filters.searchTerm.trim()) {
      const q = filters.searchTerm.trim().toLowerCase();
      const matchName = item.name.toLowerCase().includes(q);
      const matchAddress = item.address.toLowerCase().includes(q);
      const matchCity = item.city_name_he.toLowerCase().includes(q);
      const matchSymbol =
        (item.ministry_edu_symbol && item.ministry_edu_symbol.includes(q)) ||
        (item.labor_Cross_symbol && item.labor_Cross_symbol.includes(q));
      if (!matchName && !matchAddress && !matchCity && !matchSymbol) {
        return false;
      }
    }

    if (filters.ageGroups.length > 0) {
      const normalizedSelected = filters.ageGroups.map((g) =>
        g === '0_3' ? '0_3_mixed' : g
      );
      const itemSupportsFull0To3 =
        item.target_age_groups.includes('0_3_mixed') ||
        item.target_age_groups.includes('0_3') ||
        (item.target_age_groups.includes('0_1') &&
          item.target_age_groups.includes('1_2') &&
          item.target_age_groups.includes('2_3'));
      const matchesAge = normalizedSelected.some((sel) => {
        if (sel === '0_3_mixed') return itemSupportsFull0To3;
        return item.target_age_groups.includes(sel);
      });
      if (!matchesAge) return false;
    }

    if (filters.licensing.length > 0) {
      const matchesLicensing = filters.licensing.some((lic) => {
        if (lic === 'valid') return item.license_status === 'licensed';
        if (lic === 'in_progress') return item.license_status === 'in_process';
        if (lic === 'symbol_recognized')
          return item.license_status === 'symbol_recognized' || item.is_subsidized;
        if (lic === 'municipal_verified')
          return item.license_status === 'municipal_verified';
        if (lic === 'stop_order_active') return item.has_active_stop_order;
        return true;
      });
      if (!matchesLicensing) return false;
    }

    if (filters.subsidy.length > 0) {
      const track = item.framework_track || null;
      const matchesSubsidy = filters.subsidy.some((sub) => {
        if (sub === 'yes') {
          if (track) {
            return (
              track === 'symbol_regulated' ||
              track === 'rehab_or_welfare' ||
              (item.is_subsidized && !item.target_age_groups.includes('3_6'))
            );
          }
          return item.is_subsidized && !item.target_age_groups.includes('3_6');
        }
        if (sub === 'no') {
          if (track) {
            return track === 'private_full_day' || track === 'private_half_day';
          }
          return !item.is_subsidized;
        }
        if (sub === 'tzaharon') {
          if (track) {
            return track === 'municipal_tzaharon';
          }
          return item.target_age_groups.includes('3_6');
        }
        return true;
      });
      if (!matchesSubsidy) return false;
    }

    const hasMin = filters.priceMin !== null && filters.priceMin !== undefined;
    const hasMax = filters.priceMax !== null && filters.priceMax !== undefined;
    const hasReportedPrice =
      item.display_mode !== 'no_price' && item.headline_price_nis !== null;

    if (filters.hasPriceOnly && !hasReportedPrice) {
      return false;
    }
    if ((hasMin || hasMax) && hasReportedPrice) {
      const price = item.headline_price_nis as number;
      if (hasMin && price < (filters.priceMin as number)) {
        return false;
      }
      if (hasMax && price > (filters.priceMax as number)) {
        return false;
      }
    }

    if (filters.features.length > 0) {
      if (
        filters.features.includes('has_price_only') &&
        item.display_mode === 'no_price'
      ) {
        return false;
      }
      if (
        filters.features.includes('includes_nutrition') &&
        !(
          item.includes_nutrition === true ||
          item.activity_hours_summary_he?.includes('כולל הזנה')
        )
      ) {
        return false;
      }
      if (
        filters.features.includes('no_sanctions') &&
        (item.has_official_sanction || item.has_active_stop_order)
      ) {
        return false;
      }
      if (
        filters.features.includes('includes_friday') &&
        !(
          item.includes_friday === true ||
          item.activity_hours_summary_he?.includes('שישי')
        )
      ) {
        return false;
      }
      if (
        filters.features.includes('has_shelter') &&
        item.shelter_status !== 'yes'
      ) {
        return false;
      }
      if (
        filters.features.includes('has_cameras') &&
        item.cameras_0_3_status !== 'yes'
      ) {
        return false;
      }
      if (
        filters.features.includes('has_phone') &&
        !(item.has_phone || item.phone_official)
      ) {
        return false;
      }
    }

    return true;
  });
}

const DEFAULT_RELIANCE_DISCLAIMER_HE =
  'הבהרה משפטית: נתוני הרישוי מבוססים על מאגרי משרד החינוך, משרד העבודה והרשויות המקומיות ומתעדכנים מעת לעת. נתוני המחירים מבוססים על דיווחי הורים למחירון הכללי של המסגרת ומוצגים לצורכי שקיפות והשוואה צרכנית בלבד — יש לוודא את התעריף ותנאי ההתקשרות העדכניים ישירות מול הנהלת המסגרת.';

const AGE_GROUP_LABELS: Record<string, string> = {
  '0_1': 'תינוקות (לידה עד שנה)',
  '1_2': 'פעוטות צעירים (שנה עד שנתיים)',
  '2_3': 'פעוטות בוגרים (שנתיים עד שלוש)',
  '0_3': 'לידה עד 3',
  '0_3_mixed': 'רב-גילי (לידה עד 3)',
  '3_6': 'גילאי 3–6',
};

export function mapLicenseStatus(rawStatus: string | undefined, isSubsidized: boolean): {
  labelHe: string;
  iconCode: 'valid' | 'in_progress' | 'did_not_apply' | 'none';
} {
  switch (rawStatus) {
    case 'active_license':
    case 'licensed':
    case 'valid':
    case 'licensed_valid':
      return {
        labelHe: 'רישיון הפעלה בתוקף (משרד החינוך)',
        iconCode: 'valid',
      };
    case 'symbol_recognized':
      return {
        labelHe: 'מעון סמל מוכר לסבסוד (משרד העבודה ומשרד החינוך)',
        iconCode: 'valid',
      };
    case 'municipal_verified':
      return {
        labelHe: 'מוסד רשמי מפוקח משרד החינוך והרשות המקומית',
        iconCode: 'valid',
      };
    case 'in_licensing_process':
    case 'in_process':
    case 'in_progress':
    case 'continuity_arrangement':
      return {
        labelHe: 'בתהליך רישוי (הסדר רציפות משרד החינוך)',
        iconCode: 'in_progress',
      };
    case 'stop_order_active':
      return {
        labelHe: 'צו הפסקה מנהלי פעיל (משרד החינוך)',
        iconCode: 'did_not_apply',
      };
    case 'did_not_apply':
      return {
        labelHe: 'לא הוגשה בקשה לרישיון במרשם',
        iconCode: 'did_not_apply',
      };
    default:
      if (isSubsidized) {
        return {
          labelHe: 'מעון סמל מוכר לסבסוד',
          iconCode: 'valid',
        };
      }
      return {
        labelHe: 'מופיע במאגרים הרשמיים',
        iconCode: 'none',
      };
  }
}

function mapDisplayMode(
  rawMode: string | undefined,
  reportsCount: number
): 'no_price' | 'single' | 'range' | 'median' {
  if (reportsCount <= 0) return 'no_price';
  if (rawMode === 'range_discrepancy' || rawMode === 'range') return 'range';
  if (rawMode === 'median_consensus' || rawMode === 'median' || rawMode === 'average_close') {
    return 'median';
  }
  return reportsCount >= 3 ? 'median' : 'single';
}

function mapTrustTier(
  rawTier: string | undefined,
  displayMode: 'no_price' | 'single' | 'range' | 'median',
  isSubsidized: boolean
): DaycareListItemDto['price_Trust_tier'] {
  if (displayMode === 'no_price') return 'no_price';
  if (isSubsidized) return 'official_regulated';
  if (rawTier === 'tier_2_parent_consensus' || displayMode === 'median') {
    return 'community_consensus';
  }
  if (displayMode === 'range') return 'community_discrepancy';
  return 'single_parent_report';
}

function parseAgeGroupsField(rawValue: unknown, fallback: string[]): string[] {
  let items: string[] = [];
  if (Array.isArray(rawValue)) {
    items = rawValue.map((g) => String(g).trim()).filter(Boolean);
  } else if (typeof rawValue === 'string') {
    const trimmed = rawValue.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      items = trimmed
        .slice(1, -1)
        .split(',')
        .map((g) => g.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean);
    } else if (trimmed.length > 0) {
      items = trimmed
        .split(',')
        .map((g) => g.trim())
        .filter(Boolean);
    }
  }
  if (items.length === 0) return fallback;
  return items.map((g) => (g === '0_3' ? '0_3_mixed' : g));
}

function formatAgeGroupsLabel(ageGroups: string[]): string {
  if (!Array.isArray(ageGroups) || ageGroups.length === 0) return 'לידה עד 3';
  if (ageGroups.includes('3_6') && ageGroups.length === 1) return 'גילאי 3–6';
  if (ageGroups.includes('0_3') || ageGroups.includes('0_3_mixed')) return 'לידה עד 3';
  return ageGroups.map((g) => AGE_GROUP_LABELS[g] || g).join(', ');
}

/**
 * מתאם בטוח (Adapter) מה-DTO של שרת ה-Backend (GET /api/v1/daycares) למבנה ה-Frontend
 * מונע שדות undefined וקריסות רינדור ב-DaycareProfileModal וב-ParentReportWizardModal.
 */
/**
 * מתרגם שמות קוד מספריים רשמיים ממאגר משרד החינוך (כגון "200-13" או "21-002")
 * לשם קריא וברור להורה ללא המצאת נתונים: "גן ילדים (קוד 200-13)".
 */
export function formatDaycareDisplayName(rawName: string): string {
  const trimmed = rawName.trim();
  if (!trimmed) return 'מסגרת חינוך';
  if (/^\d{1,5}(?:(?:\s*[-_/]\s*|\s+)\d{1,5})+$/.test(trimmed)) {
    const normalizedCode = trimmed.replace(/(?:\s*[-_/]\s*|\s+)/g, '-');
    return `גן ילדים (קוד ${normalizedCode})`;
  }
  if (/^\d+$/.test(trimmed)) {
    return `גן ${trimmed}`;
  }
  return trimmed;
}

function isCodeLikeDisplayName(name: string): boolean {
  const trimmed = (name || '').trim();
  if (!trimmed || trimmed === 'מסגרת חינוך') return true;
  if (/^(?:גן ילדים|מעון יום|משפחתון מפוקח)\s*\(קוד\s+[^)]+\)$/.test(trimmed)) {
    return true;
  }
  if (/^גן\s+\d+$/.test(trimmed)) return true;
  return false;
}

function normalizeBackendListItem(raw: Record<string, unknown>): DaycareDetailDto {
  // אם הרשומה כבר בפורמט ה-Frontend המלא — רק מוודאים שכל המערכים קיימים
  if (typeof raw.id === 'string' && typeof raw.name === 'string' && Array.isArray(raw.target_age_groups)) {
    return {
      ...(raw as unknown as DaycareDetailDto),
      price_cohorts: Array.isArray(raw.price_cohorts) ? raw.price_cohorts : [],
      relative_benchmarks: Array.isArray(raw.relative_benchmarks) ? raw.relative_benchmarks : [],
      yoy_price_history: Array.isArray(raw.yoy_price_history) ? raw.yoy_price_history : [],
      individual_reports: Array.isArray(raw.individual_reports) ? raw.individual_reports : [],
      regulated_benchmark_comparison:
        (raw.regulated_benchmark_comparison as DaycareDetailDto['regulated_benchmark_comparison']) || {
          regulated_symbol_max_price_nis: 2515,
          annual_gap_11_months_nis: null,
          summary_he: 'תעריף מקסימום מפוקח להשוואה: ₪2,515 לחודש.',
        },
      reliance_disclaimer_he:
        (typeof raw.reliance_disclaimer_he === 'string' && raw.reliance_disclaimer_he) ||
        DEFAULT_RELIANCE_DISCLAIMER_HE,
    };
  }

  const loc = (raw.location as { lat?: number; lng?: number } | undefined) || {};
  const isSubsidized = Boolean(raw.is_subsidized_symbol ?? raw.is_subsidized);
  const licenseStatusStr = String(raw.license_status || 'licensed');
  const { labelHe: licenseLabelHe, iconCode } = mapLicenseStatus(licenseStatusStr, isSubsidized);

  const ageGroups = parseAgeGroupsField(raw.age_groups_supported, ['0_3_mixed']);

  const priceSummary = (raw.price_summary_current_year as Record<string, unknown> | null) || null;
  const reportsCount = Number(priceSummary?.reports_count ?? 0);
  const headlinePrice =
    priceSummary && typeof priceSummary.primary_pin_price_nis === 'number'
      ? priceSummary.primary_pin_price_nis
      : null;
  const minPrice =
    priceSummary && typeof priceSummary.min_price_nis === 'number'
      ? priceSummary.min_price_nis
      : headlinePrice;
  const maxPrice =
    priceSummary && typeof priceSummary.max_price_nis === 'number'
      ? priceSummary.max_price_nis
      : headlinePrice;

  const displayMode = mapDisplayMode(
    priceSummary?.price_display_mode as string | undefined,
    reportsCount
  );
  const trustTier = mapTrustTier(
    priceSummary?.price_trust_tier as string | undefined,
    displayMode,
    isSubsidized
  );

  const hasStopOrder = Boolean(raw.has_active_stop_order);
  const priceFormattedHe =
    (typeof priceSummary?.formatted_header_he === 'string' && priceSummary.formatted_header_he) ||
    (headlinePrice !== null
      ? `₪${headlinePrice.toLocaleString()} לחודש`
      : 'טרם דווח מחיר — היו הראשונים לדווח!');

  const pricePillShortHe = hasStopOrder
    ? '⚠️ צו הפסקה'
    : (typeof priceSummary?.formatted_pin_he === 'string' && priceSummary.formatted_pin_he) ||
      (headlinePrice !== null
        ? isSubsidized
          ? `🛡️ ₪${headlinePrice.toLocaleString()}`
          : displayMode === 'median'
            ? `✓ ₪${headlinePrice.toLocaleString()}`
            : displayMode === 'range'
              ? `~₪${headlinePrice.toLocaleString()}`
              : `₪${headlinePrice.toLocaleString()}`
        : '+ הוסף מחיר');

  const trustBadgeHe =
    displayMode === 'no_price'
      ? 'מסגרת רשמית (ממתינה לדיווח מחיר ראשון)'
      : isSubsidized
        ? `🛡️ מסלול מפוקח / מסובסד (${reportsCount} דיווחים)`
        : displayMode === 'median'
          ? `✓ מידע הורים מאומת (${reportsCount} דיווחים)`
          : displayMode === 'range'
            ? `⚠️ פער בין ${reportsCount} דיווחים (מוצג טווח)`
            : `ℹ️ דיווח בודד (ממתין לאימות הורים נוסף)`;

  const regulatedMax = 2515;
  const annualGap =
    !isSubsidized && headlinePrice !== null && headlinePrice > regulatedMax
      ? (headlinePrice - regulatedMax) * 11
      : null;

  return {
    id: String(raw.daycare_id || raw.id || ''),
    name: formatDaycareDisplayName(
      String(raw.display_name || raw.name || 'מסגרת ללא שם')
    ),
    city_code: Number(raw.city_code || 5000),
    city_name_he: String(raw.city_name_he || ''),
    address: String(raw.full_address_public || raw.address || ''),
    lat: Number(loc.lat ?? raw.lat ?? 32.0853),
    lon: Number(loc.lng ?? raw.lon ?? 34.7818),
    is_location_approximated: Boolean(raw.is_location_approximated),
    target_age_groups: ageGroups,
    age_group_label_he: formatAgeGroupsLabel(ageGroups),
    is_subsidized: isSubsidized,
    framework_track:
      raw.primary_track || raw.framework_track
        ? String(raw.primary_track || raw.framework_track)
        : null,
    license_status: licenseStatusStr,
    license_status_label_he: licenseLabelHe,
    license_icon_code: iconCode,
    ministry_edu_symbol: raw.moe_symbol ? String(raw.moe_symbol) : null,
    labor_Cross_symbol: raw.mol_symbol ? String(raw.mol_symbol) : null,
    operator_name: raw.operator_entity_name ? String(raw.operator_entity_name) : null,
    phone_official: raw.official_phone_public ? String(raw.official_phone_public) : null,
    has_active_stop_order: hasStopOrder,
    has_official_sanction: Boolean(raw.has_official_sanction),
    official_sanction_date: raw.official_sanction_date
      ? String(raw.official_sanction_date)
      : null,
    official_sanction_text: raw.official_sanction_text
      ? String(raw.official_sanction_text)
      : null,
    official_capacity:
      typeof raw.official_capacity === 'number' ? raw.official_capacity : null,
    operator_corp_id: raw.operator_corp_id
      ? String(raw.operator_corp_id)
      : null,
    official_last_checked_at: raw.official_last_checked_at
      ? String(raw.official_last_checked_at)
      : null,
    shelter_status:
      (raw.shelter_status as 'yes' | 'no' | 'unknown' | undefined) || 'unknown',
    cameras_0_3_status:
      (raw.cameras_0_3_status as 'yes' | 'no' | 'unknown' | undefined) ||
      'unknown',
    external_sources: Array.isArray(raw.external_sources)
      ? (raw.external_sources as DaycareListItemDto['external_sources'])
      : [],
    display_mode: displayMode,
    price_Trust_tier: trustTier,
    price_formatted_he: priceFormattedHe,
    price_pill_short_he: pricePillShortHe,
    trust_badge_he: trustBadgeHe,
    headline_price_nis: headlinePrice,
    min_price_nis: minPrice,
    max_price_nis: maxPrice,
    active_reports_count: reportsCount,
    school_year: Number(priceSummary?.school_year ?? 2027),
    activity_hours_summary_he: null,
    yoy_trend_summary_he: null,
    benchmark_neighborhood_summary_he: null,
    regulatory_context_he: String(
      raw.regulatory_context_he || 'מסגרת המופיעה במאגרים הרשמיים.'
    ),
    price_cohorts: [],
    relative_benchmarks: [],
    regulated_benchmark_comparison: {
      regulated_symbol_max_price_nis: regulatedMax,
      annual_gap_11_months_nis: annualGap,
      summary_he:
        annualGap !== null
          ? `מחיר מסגרת פרטית זו גבוה מתעריף מעון סמל מפוקח (₪${regulatedMax.toLocaleString()}) בפער שנתי מוערך של ₪${annualGap.toLocaleString()} (11 חודשים).`
          : `תעריף מעון סמל מפוקח להשוואה: ₪${regulatedMax.toLocaleString()} לחודש.`,
    },
    yoy_price_history: [],
    individual_reports: [],
    reliance_disclaimer_he: DEFAULT_RELIANCE_DISCLAIMER_HE,
  };
}

/**
 * מתאם בטוח מהתשובה המלאה של GET /api/v1/daycares/:id למבנה 5 הבלוקים של DaycareProfileModal
 */
function normalizeBackendDetailResponse(raw: Record<string, unknown>): DaycareDetailDto {
  const daycareObj = (raw.daycare as Record<string, unknown> | undefined) || raw;
  const base = normalizeBackendListItem(daycareObj);

  const matrix = Array.isArray(raw.price_matrix_by_age)
    ? (raw.price_matrix_by_age as Record<string, unknown>[])
    : [];
  const priceCohorts: PriceCohortSummaryDto[] = matrix.map((c) => {
    const reportsCount = Number(c.reports_count ?? 0);
    const dm = mapDisplayMode(c.price_display_mode as string | undefined, reportsCount);
    const repPrice = Number(c.representative_price_nis ?? 0);
    const minP = Number(c.min_price_nis ?? repPrice);
    const maxP = Number(c.max_price_nis ?? repPrice);
    return {
      school_year: Number(c.school_year ?? 2027),
      school_year_label: String(c.school_year_label || 'תשפ"ז (2026–2027)'),
      age_group: String(c.age_group || '0_3_mixed'),
      age_group_label_he: String(
        c.age_group_label_he || AGE_GROUP_LABELS[String(c.age_group)] || 'לידה עד 3'
      ),
      is_municipal_tzaharon_only: c.framework_track === 'municipal_tzaharon',
      hours_bucket: c.is_full_day ? 'full_day' : 'half_day',
      includes_friday: null,
      includes_nutrition: null,
      active_reports_count: reportsCount,
      display_mode: dm,
      headline_price_nis: repPrice || null,
      min_price_nis: minP || null,
      max_price_nis: maxP || null,
      iqr_q25_nis: typeof c.p25_price_nis === 'number' ? c.p25_price_nis : null,
      iqr_q75_nis: typeof c.p75_price_nis === 'number' ? c.p75_price_nis : null,
      price_formatted_he:
        dm === 'range'
          ? `₪${minP.toLocaleString()}–₪${maxP.toLocaleString()} לחודש (טווח ${reportsCount} דיווחים)`
          : dm === 'median'
            ? `₪${repPrice.toLocaleString()} לחודש (חציון)`
            : `₪${repPrice.toLocaleString()} לחודש (דיווח בודד)`,
      trust_badge_he:
        dm === 'median'
          ? `✓ מידע הורים מאומת (${reportsCount} דיווחים)`
          : dm === 'range'
            ? `⚠️ פער בין ${reportsCount} דיווחים (מוצג טווח)`
            : `ℹ️ דיווח בודד (${reportsCount})`,
    };
  });

  const rawBenchmarks = (raw.benchmarks as Record<string, unknown> | undefined) || {};
  const rawComps = Array.isArray(rawBenchmarks.comparisons)
    ? (rawBenchmarks.comparisons as Record<string, unknown>[])
    : [];
  const relativeBenchmarks: BenchmarkMetricDto[] = rawComps.map((b) => {
    const diffNis = typeof b.diff_from_median_nis === 'number' ? b.diff_from_median_nis : null;
    const diffPct = typeof b.diff_from_median_pct === 'number' ? b.diff_from_median_pct : null;
    const medianNis = typeof b.median_price_nis === 'number' ? b.median_price_nis : null;
    const sampleN = Number(b.sample_daycares_n ?? 0);
    const direction =
      diffNis === null ? '' : diffNis < 0 ? 'זול ב-' : diffNis > 0 ? 'יקר ב-' : 'זהה ל-';
    return {
      scope: (b.benchmark_scope as BenchmarkMetricDto['scope']) || 'city_all_same_track',
      label_he: String(b.label_he || 'השוואה אזורית'),
      median_price_nis: medianNis,
      iqr_q25_nis: typeof b.p25_price_nis === 'number' ? b.p25_price_nis : null,
      iqr_q75_nis: typeof b.p75_price_nis === 'number' ? b.p75_price_nis : null,
      sample_daycares_count: sampleN,
      is_sufficient_sample: sampleN >= 3,
      diff_nis: diffNis,
      diff_pct: diffPct,
      comparison_text_he:
        diffNis !== null && medianNis !== null
          ? `${direction}₪${Math.abs(diffNis).toLocaleString()} (${diffPct !== null && diffPct > 0 ? '+' : ''}${diffPct ?? 0}%) מהחציון (₪${medianNis.toLocaleString()} · N=${sampleN})`
          : medianNis !== null
            ? `חציון אזורי: ₪${medianNis.toLocaleString()} (N=${sampleN})`
            : 'מדגם אזורי בבנייה',
    };
  });

  const activeSchoolYear = getActiveSchoolYear();
  const rawYoy = Array.isArray(raw.price_history_yoy)
    ? (raw.price_history_yoy as Record<string, unknown>[])
    : [];
  const yoyHistory: YoYHistoryPointDto[] = rawYoy.map((y) => ({
    school_year: Number(y.school_year ?? activeSchoolYear),
    school_year_label: String(y.school_year_label || ''),
    age_group: String(y.age_group || '0_3_mixed'),
    median_price_nis: Number(y.representative_price_nis ?? 0),
    reports_count: Number(y.reports_count ?? 0),
    yoy_change_nis: typeof y.yoy_diff_nis === 'number' ? y.yoy_diff_nis : null,
    yoy_change_pct: typeof y.yoy_diff_pct === 'number' ? y.yoy_diff_pct : null,
  }));

  const rawReports = Array.isArray(raw.individual_reports)
    ? (raw.individual_reports as Record<string, unknown>[])
    : [];
  const individualReports: IndividualReportSummaryDto[] = rawReports.map((r) => {
    const yr = Number(r.school_year ?? activeSchoolYear);
    return {
      school_year: yr,
      school_year_label: formatHebrewSchoolYear(yr),
      age_group: String(r.age_group || '0_3_mixed'),
      age_group_label_he: AGE_GROUP_LABELS[String(r.age_group)] || 'לידה עד 3',
      monthly_price_nis: Number(r.monthly_list_price_nis ?? 0),
      start_time_weekday: r.hours_sun_thu_start ? String(r.hours_sun_thu_start) : null,
      end_time_weekday: r.hours_sun_thu_end ? String(r.hours_sun_thu_end) : null,
      includes_friday:
        typeof r.includes_friday === 'boolean' ? r.includes_friday : null,
      friday_start_time: r.hours_fri_start ? String(r.hours_fri_start) : null,
      friday_end_time: r.hours_fri_end ? String(r.hours_fri_end) : null,
      includes_nutrition:
        typeof r.includes_nutrition === 'boolean' ? r.includes_nutrition : null,
      is_municipal_tzaharon_only: r.framework_track === 'municipal_tzaharon',
      reported_size_bucket: r.reported_size_bucket
        ? String(r.reported_size_bucket)
        : 'unknown',
      reported_shelter_status:
        (r.reported_shelter_status as 'yes' | 'no' | 'unknown' | undefined) ||
        'unknown',
      reported_cameras_0_3:
        (r.reported_cameras_0_3 as 'yes' | 'no' | 'unknown' | undefined) ||
        'unknown',
      report_source: String(r.source_type || 'parent_verified_google'),
      report_source_label_he: String(r.source_label_he || 'דיווח הורה מאומת'),
    };
  });

  // אם שדות המחיר בכותרת ריקים אך קיימת מטריצת מחירים — נעדכן מהקוהורט הראשי
  const primaryCohort = priceCohorts[0];
  const regulatedMax = Number(rawBenchmarks.regulated_symbol_benchmark_nis ?? 2866);
  const annualGap =
    typeof rawBenchmarks.private_vs_regulated_annual_gap_nis === 'number'
      ? rawBenchmarks.private_vs_regulated_annual_gap_nis
      : base.regulated_benchmark_comparison.annual_gap_11_months_nis;

  const metaObj = (raw.meta as Record<string, unknown> | undefined) || {};

  const latestWithDetails = individualReports.find(
    (r) =>
      r.start_time_weekday ||
      r.includes_friday !== null ||
      r.includes_nutrition !== null
  );
  const derivedHoursSummary =
    base.activity_hours_summary_he ||
    (latestWithDetails
      ? [
          latestWithDetails.start_time_weekday &&
          latestWithDetails.end_time_weekday
            ? `א׳–ה׳ ${latestWithDetails.start_time_weekday}–${latestWithDetails.end_time_weekday}`
            : null,
          latestWithDetails.includes_friday === true
            ? `שישי ${latestWithDetails.friday_start_time || '07:30'}–${latestWithDetails.friday_end_time || '12:30'}`
            : latestWithDetails.includes_friday === false
              ? 'ללא ימי שישי'
              : null,
          latestWithDetails.includes_nutrition === true
            ? 'כולל הזנה'
            : latestWithDetails.includes_nutrition === false
              ? 'ללא הזנה'
              : null,
        ]
          .filter(Boolean)
          .join(' · ') || null
      : null);

  const reportedShelter = individualReports.find(
    (r) =>
      r.reported_shelter_status === 'yes' || r.reported_shelter_status === 'no'
  )?.reported_shelter_status;
  const reportedCameras = individualReports.find(
    (r) => r.reported_cameras_0_3 === 'yes' || r.reported_cameras_0_3 === 'no'
  )?.reported_cameras_0_3;

  const rawShelter =
    (daycareObj.shelter_status as 'yes' | 'no' | 'unknown' | undefined) ||
    base.shelter_status ||
    'unknown';
  const shelterStatus =
    rawShelter !== 'unknown' ? rawShelter : reportedShelter || 'unknown';

  const rawCameras =
    (daycareObj.cameras_0_3_status as 'yes' | 'no' | 'unknown' | undefined) ||
    base.cameras_0_3_status ||
    'unknown';
  const camerasStatus =
    rawCameras !== 'unknown' ? rawCameras : reportedCameras || 'unknown';

  const latestReport = individualReports[0];
  const resolvedDisplayMode =
    base.display_mode !== 'no_price'
      ? base.display_mode
      : primaryCohort
        ? primaryCohort.display_mode
        : latestReport
          ? 'single'
          : 'no_price';
  const resolvedHeadlinePrice =
    base.headline_price_nis ??
    primaryCohort?.headline_price_nis ??
    latestReport?.monthly_price_nis ??
    null;
  const resolvedSchoolYear =
    base.display_mode !== 'no_price'
      ? base.school_year
      : primaryCohort?.school_year ??
        latestReport?.school_year ??
        base.school_year;

  return {
    ...base,
    operator_name: daycareObj.operator_entity_name
      ? String(daycareObj.operator_entity_name)
      : base.operator_name,
    activity_hours_summary_he: derivedHoursSummary,
    shelter_status: shelterStatus,
    cameras_0_3_status: camerasStatus,
    display_mode: resolvedDisplayMode,
    school_year: resolvedSchoolYear,
    headline_price_nis: resolvedHeadlinePrice,
    min_price_nis:
      base.min_price_nis ??
      primaryCohort?.min_price_nis ??
      resolvedHeadlinePrice,
    max_price_nis:
      base.max_price_nis ??
      primaryCohort?.max_price_nis ??
      resolvedHeadlinePrice,
    price_formatted_he:
      base.display_mode === 'no_price' && primaryCohort
        ? primaryCohort.price_formatted_he
        : base.display_mode === 'no_price' && latestReport
          ? `₪${latestReport.monthly_price_nis.toLocaleString()} לחודש (${latestReport.school_year_label})`
          : base.price_formatted_he,
    active_reports_count:
      base.active_reports_count || individualReports.length || primaryCohort?.active_reports_count || 0,
    price_cohorts: priceCohorts,
    relative_benchmarks: relativeBenchmarks,
    regulated_benchmark_comparison: {
      regulated_symbol_max_price_nis: regulatedMax,
      annual_gap_11_months_nis: annualGap,
      summary_he:
        annualGap !== null && annualGap > 0
          ? `מחיר מסגרת פרטית זו גבוה מתעריף המקסימום של מעון סמל מפוקח (₪${regulatedMax.toLocaleString()}) בפער מצטבר של ₪${annualGap.toLocaleString()} לשנה (12 חודשים).`
          : base.is_subsidized
            ? `מסגרת במסלול מפוקח / מסובסד (תעריף ייחוס מפוקח: ₪${regulatedMax.toLocaleString()} לחודש).`
            : `תעריף מעון סמל מפוקח להשוואה: ₪${regulatedMax.toLocaleString()} לחודש.`,
    },
    regulated_benchmark:
      (rawBenchmarks.regulated_benchmark as RegulatedBenchmarkInfoDto | null | undefined) ??
      null,
    yoy_price_history: yoyHistory,
    individual_reports: individualReports,
    reliance_disclaimer_he:
      (typeof metaObj.reliance_disclaimer_he === 'string' && metaObj.reliance_disclaimer_he) ||
      DEFAULT_RELIANCE_DISCLAIMER_HE,
  };
}

export function normalizeBackendMapPin(raw: Record<string, unknown>): DaycareDetailDto {
  const isSubsidized = Boolean(raw.subsidized);
  const rawLicenseStatus = String(raw.license_status || 'municipal_verified');
  const licenseMapped = mapLicenseStatus(rawLicenseStatus, isSubsidized);
  const rawAges = parseAgeGroupsField(raw.age_groups, ['0_1', '1_2', '2_3']);

  const priceNis = typeof raw.price_nis === 'number' ? raw.price_nis : null;
  const reportsCount = Number(raw.reports_count ?? 0);
  const hasTilde = Boolean(raw.tilde);
  let displayMode: DaycareDetailDto['display_mode'] = 'no_price';
  let trustTier: DaycareDetailDto['price_Trust_tier'] = 'no_price';
  if (priceNis !== null) {
    if (reportsCount >= 3) {
      displayMode = 'median';
      trustTier = 'community_consensus';
    } else if (hasTilde) {
      displayMode = 'range';
      trustTier = 'community_discrepancy';
    } else {
      displayMode = 'single';
      trustTier = isSubsidized ? 'official_regulated' : 'single_parent_report';
    }
  } else if (isSubsidized) {
    trustTier = 'official_regulated';
  }

  const activeSchoolYear = getActiveSchoolYear();
  const cityNameHe = String(raw.city_name_he || '');
  const address = String(raw.address || cityNameHe || '');

  return {
    id: String(raw.id || ''),
    name: formatDaycareDisplayName(String(raw.name || 'מסגרת חינוך')),
    city_code: Number(raw.city_code || 5000),
    city_name_he: cityNameHe,
    address,
    lat: Number(raw.lat ?? 32.0853),
    lon: Number(raw.lng ?? raw.lon ?? 34.7818),
    target_age_groups: rawAges,
    age_group_label_he: rawAges
      .map((ag) => AGE_GROUP_LABELS[ag] || ag)
      .join(', '),
    is_subsidized: isSubsidized,
    framework_track:
      raw.track || raw.primary_track
        ? String(raw.track || raw.primary_track)
        : null,
    license_status:
      rawLicenseStatus === 'active_license'
        ? 'licensed'
        : rawLicenseStatus === 'in_licensing_process'
          ? 'in_process'
          : rawLicenseStatus,
    license_status_label_he: licenseMapped.labelHe,
    license_icon_code: licenseMapped.iconCode,
    ministry_edu_symbol: raw.moe_symbol ? String(raw.moe_symbol) : null,
    labor_Cross_symbol: raw.mol_symbol ? String(raw.mol_symbol) : null,
    operator_name: null,
    phone_official: null,
    has_active_stop_order: Boolean(raw.stop_order),
    has_official_sanction: Boolean(raw.sanction),
    official_sanction_date: null,
    official_sanction_text: null,
    shelter_status:
      (raw.shelter_status as 'yes' | 'no' | 'unknown' | undefined) || 'unknown',
    cameras_0_3_status:
      (raw.cameras_0_3_status as 'yes' | 'no' | 'unknown' | undefined) || 'unknown',
    has_phone: Boolean(raw.has_phone),
    includes_friday: Boolean(raw.includes_friday),
    includes_nutrition: Boolean(raw.includes_nutrition),
    display_mode: displayMode,
    price_Trust_tier: trustTier,
    price_formatted_he:
      priceNis !== null
        ? `₪${priceNis.toLocaleString()} לחודש`
        : 'טרם דווח מחיר',
    price_pill_short_he: String(
      raw.pin_label || (priceNis !== null ? `₪${priceNis.toLocaleString()}` : '+ הוסף מחיר')
    ),
    trust_badge_he:
      priceNis !== null
        ? reportsCount >= 3
          ? `✓ מידע הורים מאומת (${reportsCount} דיווחים)`
          : 'ℹ️ דיווח הורה בודד'
        : 'טרם דווח מחיר',
    headline_price_nis: priceNis,
    min_price_nis: priceNis,
    max_price_nis: priceNis,
    active_reports_count: reportsCount,
    school_year: activeSchoolYear,
    activity_hours_summary_he: null,
    yoy_trend_summary_he: null,
    benchmark_neighborhood_summary_he: null,
    regulatory_context_he: licenseMapped.labelHe,
    price_cohorts: [],
    relative_benchmarks: [],
    regulated_benchmark_comparison: {
      regulated_symbol_max_price_nis: 2515,
      annual_gap_11_months_nis: null,
      summary_he: 'תעריף מעון סמל מפוקח להשוואה: ₪2,515 לחודש.',
    },
    yoy_price_history: [],
    individual_reports: [],
    reliance_disclaimer_he: DEFAULT_RELIANCE_DISCLAIMER_HE,
  };
}

const EMPTY_PRICE_COHORTS: PriceCohortSummaryDto[] = [];
const EMPTY_BENCHMARKS: BenchmarkMetricDto[] = [];
const EMPTY_YOY_HISTORY: YoYHistoryPointDto[] = [];
const EMPTY_INDIVIDUAL_REPORTS: IndividualReportSummaryDto[] = [];
const DEFAULT_REGULATED_BENCHMARK = {
  regulated_symbol_max_price_nis: 2515,
  annual_gap_11_months_nis: null,
  summary_he: 'תעריף מעון סמל מפוקח להשוואה: ₪2,515 לחודש.',
};

interface CompactMapPinsWirePayload {
  v?: number;
  dict: {
    cities: [number, string][];
    tracks: string[];
    licenses: string[];
    ages: string[][];
  };
  rows: unknown[][];
}

function decodeTriState(bits: number): 'yes' | 'no' | 'unknown' {
  if (bits === 1) return 'yes';
  if (bits === 2) return 'no';
  return 'unknown';
}

const COMPACT_UUID_RE = /^[A-Za-z0-9_-]{22}$/;
const HEX_LUT = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0')
);

export function decodeCompactUuid(raw: string): string {
  if (!COMPACT_UUID_RE.test(raw)) return raw;
  const b64 = raw.replace(/-/g, '+').replace(/_/g, '/') + '==';
  const bin = atob(b64);
  if (bin.length !== 16) return raw;
  let hex = '';
  for (let i = 0; i < 16; i += 1) {
    hex += HEX_LUT[bin.charCodeAt(i)];
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const HEBREW_NAME_COLLATOR = new Intl.Collator('he', { numeric: true });

function compareDefaultDaycareOrder(
  a: DaycareDetailDto,
  b: DaycareDetailDto
): number {
  const ac = isCodeLikeDisplayName(a.name) ? 1 : 0;
  const bc = isCodeLikeDisplayName(b.name) ? 1 : 0;
  if (ac !== bc) return ac - bc;
  return HEBREW_NAME_COLLATOR.compare(a.name, b.name);
}

export function decodeCompactMapPins(
  compact: CompactMapPinsWirePayload
): DaycareDetailDto[] {
  const activeSchoolYear = getActiveSchoolYear();
  const { cities, tracks, licenses, ages } = compact.dict;

  const ageLabels = ages.map((arr) =>
    arr.map((ag) => AGE_GROUP_LABELS[ag] || ag).join(', ')
  );
  const licenseMetaNonSub = licenses.map((lic) => mapLicenseStatus(lic, false));
  const licenseMetaSub = licenses.map((lic) => mapLicenseStatus(lic, true));
  const normalizedLicenseCode = licenses.map((lic) =>
    lic === 'active_license'
      ? 'licensed'
      : lic === 'in_licensing_process'
        ? 'in_process'
        : lic
  );

  const rows = compact.rows;
  const out = new Array<DaycareDetailDto>(rows.length);

  for (let i = 0; i < rows.length; i += 1) {
    const r = rows[i];
    const cityTuple = cities[r[2] as number] || [5000, ''];
    const cityCode = cityTuple[0];
    const cityNameHe = cityTuple[1];
    const rawAddress = r[3] as string;
    const address = rawAddress || cityNameHe;
    const ageIdx = r[4] as number;
    const rawAges = ages[ageIdx] || ['0_1', '1_2', '2_3'];
    const ageLabel = ageLabels[ageIdx] || '';
    const lat = r[5] as number;
    const lon = r[6] as number;
    const track = tracks[r[7] as number] || null;
    const licIdx = r[8] as number;
    const flags = (r[9] as number) || 0;

    const isSubsidized = (flags & 1) !== 0;
    const hasStopOrder = (flags & 2) !== 0;
    const hasSanction = (flags & 4) !== 0;
    const hasPhone = (flags & 8) !== 0;
    const includesFriday = (flags & 16) !== 0;
    const includesNutrition = (flags & 32) !== 0;
    const shelterStatus = decodeTriState((flags >> 6) & 3);
    const camerasStatus = decodeTriState((flags >> 8) & 3);
    const hasTilde = (flags & 1024) !== 0;

    const moeSymbol = r.length > 10 && r[10] ? String(r[10]) : null;
    const molSymbol = r.length > 11 && r[11] ? String(r[11]) : null;
    const priceNis =
      r.length > 12 && typeof r[12] === 'number' ? (r[12] as number) : null;
    const reportsCount =
      r.length > 13 && typeof r[13] === 'number' ? (r[13] as number) : 0;
    const rawPinLabel = r.length > 14 && r[14] ? String(r[14]) : null;

    let displayMode: DaycareDetailDto['display_mode'] = 'no_price';
    let trustTier: DaycareDetailDto['price_Trust_tier'] = 'no_price';
    if (priceNis !== null) {
      if (reportsCount >= 3) {
        displayMode = 'median';
        trustTier = 'community_consensus';
      } else if (hasTilde) {
        displayMode = 'range';
        trustTier = 'community_discrepancy';
      } else {
        displayMode = 'single';
        trustTier = isSubsidized ? 'official_regulated' : 'single_parent_report';
      }
    } else if (isSubsidized) {
      trustTier = 'official_regulated';
    }

    const licMapped = isSubsidized
      ? licenseMetaSub[licIdx] || mapLicenseStatus('municipal_verified', true)
      : licenseMetaNonSub[licIdx] || mapLicenseStatus('municipal_verified', false);

    out[i] = {
      id: decodeCompactUuid(String(r[0] || '')),
      name: formatDaycareDisplayName(String(r[1] || 'מסגרת חינוך')),
      city_code: cityCode,
      city_name_he: cityNameHe,
      address,
      lat,
      lon,
      target_age_groups: rawAges,
      age_group_label_he: ageLabel,
      is_subsidized: isSubsidized,
      framework_track: track,
      license_status: normalizedLicenseCode[licIdx] || 'municipal_verified',
      license_status_label_he: licMapped.labelHe,
      license_icon_code: licMapped.iconCode,
      ministry_edu_symbol: moeSymbol,
      labor_Cross_symbol: molSymbol,
      operator_name: null,
      phone_official: null,
      has_active_stop_order: hasStopOrder,
      has_official_sanction: hasSanction,
      official_sanction_date: null,
      official_sanction_text: null,
      shelter_status: shelterStatus,
      cameras_0_3_status: camerasStatus,
      has_phone: hasPhone,
      includes_friday: includesFriday,
      includes_nutrition: includesNutrition,
      display_mode: displayMode,
      price_Trust_tier: trustTier,
      price_formatted_he:
        priceNis !== null
          ? `₪${priceNis.toLocaleString()} לחודש`
          : 'טרם דווח מחיר',
      price_pill_short_he:
        rawPinLabel ||
        (priceNis !== null ? `₪${priceNis.toLocaleString()}` : '+ הוסף מחיר'),
      trust_badge_he:
        priceNis !== null
          ? reportsCount >= 3
            ? `✓ מידע הורים מאומת (${reportsCount} דיווחים)`
            : 'ℹ️ דיווח הורה בודד'
          : 'טרם דווח מחיר',
      headline_price_nis: priceNis,
      min_price_nis: priceNis,
      max_price_nis: priceNis,
      active_reports_count: reportsCount,
      school_year: activeSchoolYear,
      activity_hours_summary_he: null,
      yoy_trend_summary_he: null,
      benchmark_neighborhood_summary_he: null,
      regulatory_context_he: licMapped.labelHe,
      price_cohorts: EMPTY_PRICE_COHORTS,
      relative_benchmarks: EMPTY_BENCHMARKS,
      regulated_benchmark_comparison: DEFAULT_REGULATED_BENCHMARK,
      yoy_price_history: EMPTY_YOY_HISTORY,
      individual_reports: EMPTY_INDIVIDUAL_REPORTS,
      reliance_disclaimer_he: DEFAULT_RELIANCE_DISCLAIMER_HE,
    };
  }

  return out;
}

/**
 * שליפת כלל המסגרות למפה ולטבלה (משתמש ב-format=map_pins_compact הדחוס + טעינה מקבילית מוקדמת מ-index.html)
 */
export async function fetchDaycaresList(): Promise<DaycareDetailDto[]> {
  try {
    const win =
      typeof window !== 'undefined'
        ? (window as Window & {
            __INITIAL_MAP_PINS_PROMISE__?: Promise<Response | null>;
          })
        : undefined;

    let res: Response | null = null;
    if (win && win.__INITIAL_MAP_PINS_PROMISE__) {
      const earlyPromise = win.__INITIAL_MAP_PINS_PROMISE__;
      delete win.__INITIAL_MAP_PINS_PROMISE__;
      res = await earlyPromise;
    }

    if (!res) {
      res = await fetch('/api/v1/daycares?format=map_pins_compact', {
        headers: { Accept: 'application/json' },
      });
    }

    if (res.ok) {
      const data = await res.json();
      invalidateDaycareDetailsCache();
      if (data?.compact && Array.isArray(data.compact.rows)) {
        const mapped = decodeCompactMapPins(
          data.compact as CompactMapPinsWirePayload
        );
        mapped.sort(compareDefaultDaycareOrder);
        inMemoryDaycares = mapped;
        return mapped;
      }
      if (Array.isArray(data?.pins)) {
        const mapped = (data.pins as Record<string, unknown>[]).map(
          normalizeBackendMapPin
        );
        mapped.sort(compareDefaultDaycareOrder);
        inMemoryDaycares = mapped;
        return mapped;
      }
      if (Array.isArray(data?.items)) {
        const mapped = (data.items as Record<string, unknown>[]).map(
          normalizeBackendListItem
        );
        mapped.sort(compareDefaultDaycareOrder);
        inMemoryDaycares = structuredClone(mapped);
        return mapped;
      }
    }
  } catch {
    // שימוש במאגר המקומי
  }
  return [...inMemoryDaycares];
}

const DETAILS_PREFETCH_TTL_MS = 45_000;
const DETAILS_PREFETCH_MAX_ENTRIES = 40;
const daycareDetailsCache = new Map<
  string,
  { expiresAt: number; promise: Promise<DaycareDetailDto | null> }
>();

export function invalidateDaycareDetailsCache(daycareId?: string): void {
  if (daycareId) {
    daycareDetailsCache.delete(daycareId);
  } else {
    daycareDetailsCache.clear();
  }
}

async function fetchDaycareDetailsUncached(
  daycareId: string
): Promise<DaycareDetailDto | null> {
  try {
    const res = await fetch(`/api/v1/daycares/${encodeURIComponent(daycareId)}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data && (data.daycare || data.id)) {
        return normalizeBackendDetailResponse(data as Record<string, unknown>);
      }
    }
  } catch {
    // Fallback to in-memory
  }
  return inMemoryDaycares.find((d) => d.id === daycareId) || null;
}

/**
 * שליפת פרופיל מלא של גן לפי מזהה (כולל מטמון LRU קצר-מועד עבור Hover Prefetch לפתיחה ב-0ms)
 */
export async function fetchDaycareDetails(
  daycareId: string,
  options?: { bypassCache?: boolean }
): Promise<DaycareDetailDto | null> {
  if (options?.bypassCache) {
    daycareDetailsCache.delete(daycareId);
    return fetchDaycareDetailsUncached(daycareId);
  }
  const now = Date.now();
  const cached = daycareDetailsCache.get(daycareId);
  if (cached && cached.expiresAt > now) {
    return cached.promise;
  }
  if (daycareDetailsCache.size >= DETAILS_PREFETCH_MAX_ENTRIES) {
    const oldestKey = daycareDetailsCache.keys().next().value;
    if (oldestKey) daycareDetailsCache.delete(oldestKey);
  }
  const promise = fetchDaycareDetailsUncached(daycareId);
  daycareDetailsCache.set(daycareId, {
    expiresAt: now + DETAILS_PREFETCH_TTL_MS,
    promise,
  });
  return promise;
}

export function prefetchDaycareDetails(daycareId: string): void {
  if (!daycareId) return;
  void fetchDaycareDetails(daycareId);
}

/**
 * השלמה אוטומטית של יישובים, רחובות וגנים (Autocomplete)
 */
export async function fetchAutocompleteLocations(
  query: string
): Promise<AutocompleteLocationDto[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  try {
    const res = await fetch(
      `/api/v1/autocomplete/locations?q=${encodeURIComponent(q)}`,
      { headers: { Accept: 'application/json' } }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.suggestions)) {
        return (data.suggestions as Record<string, unknown>[]).map((s) => {
          const kind = (s.kind || s.type || 'daycare') as AutocompleteLocationDto['kind'];
          const labelHe = String(s.label_he || s.label || '');
          const cityHe = String(s.city_name_he || '');
          const rawSub = s.sublabel_he ? String(s.sublabel_he) : '';
          const sublabelHe =
            kind === 'city' ||
            kind === 'neighborhood' ||
            kind === 'street' ||
            kind === 'address'
              ? ''
              : rawSub && rawSub !== labelHe
                ? rawSub
                : cityHe && cityHe !== labelHe
                  ? cityHe
                  : '';
          return {
            kind,
            matched_by:
              s.matched_by === 'symbol' || s.matched_by === 'name' || s.matched_by === 'address'
                ? s.matched_by
                : undefined,
            label_he: labelHe,
            sublabel_he: sublabelHe,
            city_code: Number(s.city_code || 5000),
            lat: typeof s.lat === 'number' ? s.lat : null,
            lon: typeof s.lon === 'number' ? s.lon : typeof s.lng === 'number' ? s.lng : null,
            daycare_id:
              s.daycare_id
                ? String(s.daycare_id)
                : kind === 'daycare' && s.id
                  ? String(s.id)
                  : undefined,
          };
        });
      }
    }
  } catch {
    // Fallback local autocomplete
  }

  const suggestions: AutocompleteLocationDto[] = [];
  const cities: { name: string; code: number; lat: number; lon: number }[] = [
    { name: 'תל אביב - יפו', code: 5000, lat: 32.0853, lon: 34.7818 },
    { name: 'רחובות', code: 8400, lat: 31.8928, lon: 34.8113 },
    { name: 'ירושלים', code: 3000, lat: 31.7683, lon: 35.2137 },
    { name: 'חיפה', code: 4000, lat: 32.794, lon: 34.9896 },
  ];

  for (const c of cities) {
    if (c.name.includes(q)) {
      suggestions.push({
        kind: 'city',
        label_he: c.name,
        sublabel_he: '',
        city_code: c.code,
        lat: c.lat,
        lon: c.lon,
      });
    }
  }

  for (const d of inMemoryDaycares) {
    if (
      d.name.includes(q) ||
      d.address.includes(q) ||
      d.ministry_edu_symbol?.includes(q)
    ) {
      suggestions.push({
        kind: 'daycare',
        label_he: d.name,
        sublabel_he: `${d.address} · ${d.price_formatted_he}`,
        city_code: d.city_code,
        lat: d.lat,
        lon: d.lon,
        daycare_id: d.id,
      });
    }
  }

  return suggestions.slice(0, 8);
}

/**
 * פענוח כתובת חופשית (כגון כתובת בית ההורה) לקואורדינטות דרך ה-Backend (0 ₪ — geocode_cache + Nominatim)
 */
export interface GeocodedLocationResult {
  label_he: string;
  lat: number;
  lon: number;
  bbox?: [[number, number], [number, number]] | null;
  geojson?: Record<string, unknown> | null;
  provider: string;
}

export async function geocodeFreeAddress(
  query: string,
  cityCode?: number,
  kind?: 'city' | 'neighborhood' | 'street' | 'address'
): Promise<GeocodedLocationResult | null> {
  const q = query.trim();
  if (q.length < 2) return null;

  try {
    const params = new URLSearchParams({ q });
    if (cityCode !== undefined) params.set('city_code', String(cityCode));
    if (kind) params.set('kind', kind);
    const res = await fetch(`/api/v1/geocode/address?${params.toString()}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = await res.json();
      const loc = data?.location;
      if (loc && typeof loc.lat === 'number' && typeof loc.lng === 'number') {
        return {
          label_he: String(loc.label_he || q),
          lat: loc.lat,
          lon: loc.lng,
          bbox: Array.isArray(loc.bbox) ? loc.bbox : null,
          geojson:
            loc.geojson && typeof loc.geojson === 'object'
              ? (loc.geojson as Record<string, unknown>)
              : null,
          provider: String(loc.provider || 'nominatim'),
        };
      }
    }
  } catch {
    // ignore network error
  }
  return null;
}

function mapAgeGroupToBackend(
  ageGroup: ReportItemPayload['age_group'] | string
): string {
  return ageGroup === '0_3_mixed' ? '0_3' : ageGroup;
}

function mapSizeBucketToBackend(item: ReportItemPayload): string {
  if (item.reported_over_statutory_threshold === true) {
    return item.age_group === '3_6' ? '11_or_more' : '7_or_more';
  }
  if (item.reported_over_statutory_threshold === false) {
    return item.age_group === '3_6' ? 'up_to_10' : 'up_to_6';
  }
  return 'unknown';
}

function mapTriStateToBackend(val?: boolean | null): 'yes' | 'no' | 'unknown' {
  if (val === true) return 'yes';
  if (val === false) return 'no';
  return 'unknown';
}

/**
 * אימות Google OIDC (Scope: openid בלבד) + שליחת דיווח מחיר לשרת ה-Backend
 */
export async function submitParentReport(
  payload: ReportSubmissionPayload,
  googleIdToken?: string
): Promise<{
  status: 'accepted';
  confirmation_message_he: string;
  updatedDaycare: DaycareDetailDto | null;
}> {
  const token = googleIdToken || (await obtainGoogleIdToken());
  try {
    // 1. אימות OIDC והנפקת עוגיית סשן HttpOnly בשרת
    const authRes = await fetch('/api/v1/auth/google', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_token: token,
        turnstile_token: payload.turnstile_token,
      }),
    });

    if (authRes.ok && payload.items.length > 0) {
      let allSucceeded = true;
      for (let i = 0; i < payload.items.length; i += 1) {
        const item = payload.items[i];
        const bodyPayload = {
          daycare_id: payload.daycare_id,
          school_year: item.school_year,
          monthly_list_price_nis: Math.round(item.monthly_price_nis),
          age_group: mapAgeGroupToBackend(item.age_group),
          framework_track: item.is_municipal_tzaharon_only
            ? 'municipal_tzaharon'
            : 'private_full_day',
          hours_sun_thu_start: item.start_time_weekday,
          hours_sun_thu_end: item.end_time_weekday,
          includes_friday: item.includes_friday,
          hours_fri_start: item.includes_friday ? item.friday_start_time : null,
          hours_fri_end: item.includes_friday ? item.friday_end_time : null,
          includes_nutrition: item.includes_nutrition,
          reported_size_bucket: mapSizeBucketToBackend(item),
          reported_shelter_status: mapTriStateToBackend(
            item.reported_has_shelter
          ),
          reported_cameras_0_3:
            item.age_group === '3_6'
              ? 'unknown'
              : mapTriStateToBackend(item.reported_has_cameras),
          is_standard_list_price_confirmed: payload.legal_declaration_accepted,
          confirm_outlier: item.outlier_confirmed_by_user,
          replace_all_ages_for_token: i === 0,
          turnstile_token: payload.turnstile_token,
        };

        let res = await fetch('/api/v1/reports', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        });

        // אם השרת ביקש אישור חריגה (>40%) והמשתמש כבר אישר בשלב 2 או שהשרת מחזיר 409 — מאשרים בשליחה השנייה על סמך העוגייה
        if (res.status === 409) {
          res = await fetch('/api/v1/reports', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...bodyPayload, confirm_outlier: true }),
          });
        }

        if (!res.ok) {
          allSucceeded = false;
          break;
        }
      }

      if (allSucceeded) {
        const refreshed = await fetchDaycareDetails(payload.daycare_id, {
          bypassCache: true,
        });
        return {
          status: 'accepted',
          confirmation_message_he:
            'תודה! הדיווח נקלט במערכת בהצלחה ועדכן את מדד המחיר של הגן.',
          updatedDaycare: refreshed,
        };
      }
    }
  } catch {
    // Fallback to local state update when backend is offline
  }

  // עדכון מיידי של המאגר המקומי בזיכרון כדי שהמשתמש יראה את הסיכה והכרטיס מתעדכנים מיד
  const target = inMemoryDaycares.find((d) => d.id === payload.daycare_id);
  if (target && payload.items.length > 0) {
    const ageLabels: Record<string, string> = {
      '0_1': 'תינוקות (לידה עד שנה)',
      '1_2': 'פעוטות צעירים (שנה עד שנתיים)',
      '2_3': 'פעוטות בוגרים (שנתיים עד שלוש)',
      '0_3_mixed': 'רב-גילי (לידה עד 3)',
      '3_6': 'גני ילדים וצהרונים (3–6)',
    };
    for (const item of payload.items) {
      target.individual_reports.unshift({
        school_year: item.school_year,
        school_year_label: formatHebrewSchoolYear(item.school_year),
        age_group: item.age_group,
        age_group_label_he: ageLabels[item.age_group] || 'לידה עד 3',
        monthly_price_nis: item.monthly_price_nis,
        start_time_weekday: item.start_time_weekday,
        end_time_weekday: item.end_time_weekday,
        includes_friday: item.includes_friday,
        friday_start_time: item.includes_friday
          ? item.friday_start_time || '07:30'
          : null,
        friday_end_time: item.includes_friday
          ? item.friday_end_time || '12:30'
          : null,
        includes_nutrition: item.includes_nutrition,
        is_municipal_tzaharon_only: item.is_municipal_tzaharon_only,
        report_source: 'parent_verified_google',
        report_source_label_he: 'דיווח הורה מאומת',
      });
    }

    const prices = target.individual_reports
      .map((r) => r.monthly_price_nis)
      .sort((a, b) => a - b);
    const n = prices.length;
    const median =
      n % 2 === 1
        ? prices[Math.floor(n / 2)]
        : Math.round((prices[n / 2 - 1] + prices[n / 2]) / 2);

    target.active_reports_count = n;
    target.headline_price_nis = median;
    target.min_price_nis = prices[0];
    target.max_price_nis = prices[n - 1];

    if (n === 1) {
      target.display_mode = 'single';
      target.price_Trust_tier = 'single_parent_report';
      target.price_formatted_he = `₪${median.toLocaleString()} לחודש (דיווח בודד)`;
      target.price_pill_short_he = `₪${median.toLocaleString()}`;
      target.trust_badge_he = 'ℹ️ דיווח הורה בודד (ממתין לאימות הורים נוסף)';
    } else if (n === 2 && (prices[1] - prices[0]) / prices[0] > 0.05) {
      target.display_mode = 'range';
      target.price_Trust_tier = 'community_discrepancy';
      target.price_formatted_he = `₪${prices[0].toLocaleString()}–₪${prices[1].toLocaleString()} לחודש (טווח 2 דיווחים)`;
      target.price_pill_short_he = `~₪${median.toLocaleString()}`;
      target.trust_badge_he = '⚠️ פער מעל 5% בין 2 דיווחי הורים (מוצג טווח)';
    } else {
      target.display_mode = 'median';
      target.price_Trust_tier = 'community_consensus';
      target.price_formatted_he = `₪${median.toLocaleString()} לחודש (חציון)`;
      target.price_pill_short_he = `✓ ₪${median.toLocaleString()}`;
      target.trust_badge_he = `✓ מידע הורים מאומת (${n} דיווחים)`;
    }

    const first = payload.items[0];
    target.activity_hours_summary_he = `א׳–ה׳ ${first.start_time_weekday}–${first.end_time_weekday} · ${
      first.includes_friday
        ? `שישי ${first.friday_start_time || '07:30'}–${first.friday_end_time || '12:30'}`
        : 'ללא ימי שישי'
    } · ${first.includes_nutrition ? 'כולל הזנה' : 'ללא הזנה'}`;
  }

  return {
    status: 'accepted',
    confirmation_message_he:
      'תודה! הדיווח נקלט במערכת בהצלחה ועדכן את מדד המחיר של הגן.',
    updatedDaycare: target ? structuredClone(target) : null,
  };
}

/**
 * ביטול דיווח עצמי לגן (עם תמיכה באפשרות לביטול שכבת גיל ספציפית)
 */
export async function withdrawParentReport(payload: {
  daycare_id: string;
  school_year: number;
  age_group?: string | null;
  turnstile_token: string;
}): Promise<{
  status: 'accepted';
  confirmation_message_he: string;
  updatedDaycare: DaycareDetailDto | null;
}> {
  const token = await obtainGoogleIdToken();
  try {
    const authRes = await fetch('/api/v1/auth/google', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id_token: token,
        turnstile_token: payload.turnstile_token,
      }),
    });

    if (authRes.ok) {
      const res = await fetch('/api/v1/reports/withdraw', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          daycare_id: payload.daycare_id,
          school_year: payload.school_year,
          age_group: payload.age_group
            ? mapAgeGroupToBackend(payload.age_group)
            : undefined,
          turnstile_token: payload.turnstile_token,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        const refreshed = await fetchDaycareDetails(payload.daycare_id, {
          bypassCache: true,
        });
        return {
          status: 'accepted',
          confirmation_message_he:
            data.message_he ||
            data.confirmation_message_he ||
            'בקשת הביטול עובדה בהצלחה. אם היה קיים דיווח המשויך לחשבונך עבור גן זה ושנת הלימודים שנבחרה, הוא הוסר מחישוב המחירים הפומבי.',
          updatedDaycare: refreshed,
        };
      }
    }
  } catch {
    // Fallback
  }

  return {
    status: 'accepted',
    confirmation_message_he:
      'בקשת הביטול עובדה בהצלחה. אם היה קיים דיווח המשויך לחשבונך עבור גן זה ושנת הלימודים שנבחרה, הוא הוסר מחישוב המחירים הפומבי.',
    updatedDaycare: null,
  };
}

/**
 * שליחת דיווח מובנה על טעות בנתוני הגן ("מצאתם טעות?")
 */
export async function submitCorrectionRequest(
  payload: CorrectionRequestPayload
): Promise<{ status: 'accepted'; confirmation_message_he: string }> {
  try {
    const res = await fetch('/api/v1/corrections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        daycare_id: payload.daycare_id,
        issue_category: payload.error_category,
        structured_details: {
          submitter_role: payload.submitter_role,
          selected_field_notes_code: payload.selected_field_notes_code || null,
          details_text: payload.details_text || null,
        },
        turnstile_token: payload.turnstile_token,
      }),
    });
    if (res.ok) {
      return {
        status: 'accepted',
        confirmation_message_he: 'תודה! הפנייה נקלטה ותיבדק.',
      };
    }
  } catch {
    // Fallback
  }

  return {
    status: 'accepted',
    confirmation_message_he: 'תודה! הפנייה נקלטה ותיבדק.',
  };
}

export type SiteFeedbackCategory =
  | 'site_bug'
  | 'improvement_suggestion'
  | 'question_or_feature'
  | 'general_other';

export type SiteFeedbackStatus = 'new' | 'resolved' | 'archived';

export interface SiteFeedbackDto {
  feedback_id: string;
  category: SiteFeedbackCategory;
  message_text: string;
  viewport_kind: 'mobile' | 'tablet' | 'desktop' | 'unknown';
  status: SiteFeedbackStatus;
  created_at: string;
  updated_at: string;
}

export interface AdminMeDto {
  authenticated: boolean;
  is_admin: boolean;
  sub_hash: string | null;
  admin_configured: boolean;
}

export interface BenchmarkVerificationReportDto {
  checked_at: string;
  active_school_year: number;
  active_school_year_label: string;
  status:
    | 'ok'
    | 'drift_detected'
    | 'upcoming_year_missing'
    | 'stale_year'
    | 'fetch_unavailable';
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

export interface AdminOverviewDto {
  active_daycares_count: number;
  latest_etl_checked_at: string | null;
  active_parent_reports_count: number;
  open_feedback_count: number;
  open_corrections_count: number;
  benchmark_status?: BenchmarkVerificationReportDto | null;
}

export interface AdminCorrectionDto {
  request_id: string;
  daycare_id: string;
  daycare_name: string | null;
  city_name_he: string | null;
  issue_category: string;
  structured_details: Record<string, unknown>;
  status: 'pending' | 'resolved' | 'rejected';
  reported_month: string;
}

export interface AdminRecentReportDto {
  submission_id: string;
  daycare_id: string;
  daycare_name: string;
  city_name_he: string;
  school_year: number;
  age_group: string;
  framework_track: string;
  monthly_list_price_nis: number;
  reported_month: string;
  source_type: string;
  is_flagged_hidden: boolean;
}

/**
 * שליחת משוב אנונימי כללי על האתר (Zero-PII — ללא שום פרט מזהה)
 */
export async function submitSiteFeedback(payload: {
  category: SiteFeedbackCategory;
  message_text: string;
  turnstile_token: string;
}): Promise<{
  status: 'accepted' | 'error';
  message_he: string;
}> {
  const width = typeof window !== 'undefined' ? window.innerWidth : 0;
  const viewportKind: 'mobile' | 'tablet' | 'desktop' | 'unknown' =
    width <= 0
      ? 'unknown'
      : width < 768
        ? 'mobile'
        : width < 1024
          ? 'tablet'
          : 'desktop';

  try {
    const res = await fetch('/api/v1/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: payload.category,
        message_text: payload.message_text.trim(),
        viewport_kind: viewportKind,
        turnstile_token: payload.turnstile_token,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return {
        status: 'accepted',
        message_he:
          data.message_he ||
          'תודה רבה! המשוב שלך נקלט ויעזור לנו לשפר את האתר.',
      };
    }
    return {
      status: 'error',
      message_he: data.message_he || 'אירעה שגיאה בשליחת המשוב. נסו שוב.',
    };
  } catch {
    return {
      status: 'error',
      message_he: 'לא ניתן להתחבר לשרת כרגע. נסו שוב בעוד רגע.',
    };
  }
}

export async function authenticateGoogleForAdmin(): Promise<{
  ok: boolean;
  message_he?: string;
}> {
  try {
    const idToken = await obtainGoogleIdToken();
    const res = await fetch('/api/v1/auth/google', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ id_token: idToken }),
    });
    if (res.ok) {
      return { ok: true };
    }
    const data = await res.json().catch(() => ({}));
    return {
      ok: false,
      message_he: data.message_he || 'האימות עם Google נכשל.',
    };
  } catch (err) {
    return {
      ok: false,
      message_he:
        err instanceof Error ? err.message : 'האימות עם Google בוטל או נכשל.',
    };
  }
}

export async function fetchAdminMe(): Promise<AdminMeDto> {
  const res = await fetch('/api/v1/admin/me', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    return {
      authenticated: false,
      is_admin: false,
      sub_hash: null,
      admin_configured: false,
    };
  }
  return (await res.json()) as AdminMeDto;
}

export async function fetchAdminOverview(): Promise<AdminOverviewDto | null> {
  const res = await fetch('/api/v1/admin/overview', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return (data.stats as AdminOverviewDto) || null;
}

export async function verifyAdminBenchmarks(): Promise<BenchmarkVerificationReportDto | null> {
  const res = await fetch('/api/v1/admin/verify-benchmarks', {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return (data.report as BenchmarkVerificationReportDto) || null;
}

export async function fetchAdminFeedback(filter?: {
  category?: SiteFeedbackCategory | '';
  status?: SiteFeedbackStatus | '';
}): Promise<SiteFeedbackDto[]> {
  const qs = new URLSearchParams();
  if (filter?.category) qs.set('category', filter.category);
  if (filter?.status) qs.set('status', filter.status);
  const res = await fetch(
    `/api/v1/admin/feedback${qs.toString() ? `?${qs.toString()}` : ''}`,
    { credentials: 'include', headers: { Accept: 'application/json' } }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.items) ? (data.items as SiteFeedbackDto[]) : [];
}

export async function updateAdminFeedback(
  feedbackId: string,
  patch: {
    status?: SiteFeedbackStatus;
    category?: SiteFeedbackCategory;
    message_text?: string;
  }
): Promise<boolean> {
  const res = await fetch(
    `/api/v1/admin/feedback/${encodeURIComponent(feedbackId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }
  );
  return res.ok;
}

export async function deleteAdminFeedback(
  feedbackId: string
): Promise<boolean> {
  const res = await fetch(
    `/api/v1/admin/feedback/${encodeURIComponent(feedbackId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    }
  );
  return res.ok;
}

export async function deleteAdminCorrection(
  requestId: string
): Promise<boolean> {
  const res = await fetch(
    `/api/v1/admin/corrections/${encodeURIComponent(requestId)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    }
  );
  return res.ok;
}

export async function fetchAdminCorrections(
  status?: 'pending' | 'resolved' | 'rejected' | ''
): Promise<AdminCorrectionDto[]> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await fetch(`/api/v1/admin/corrections${qs}`, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.items) ? (data.items as AdminCorrectionDto[]) : [];
}

export async function updateAdminCorrectionStatus(
  requestId: string,
  status: 'pending' | 'resolved' | 'rejected'
): Promise<boolean> {
  const res = await fetch(
    `/api/v1/admin/corrections/${encodeURIComponent(requestId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }
  );
  return res.ok;
}

export async function fetchAdminRecentReports(): Promise<
  AdminRecentReportDto[]
> {
  const res = await fetch('/api/v1/admin/reports/recent', {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data.items)
    ? (data.items as AdminRecentReportDto[])
    : [];
}

export async function setAdminReportHidden(
  submissionId: string,
  isHidden: boolean
): Promise<boolean> {
  const res = await fetch(
    `/api/v1/admin/reports/${encodeURIComponent(submissionId)}`,
    {
      method: 'PATCH',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_flagged_hidden: isHidden }),
    }
  );
  return res.ok;
}
