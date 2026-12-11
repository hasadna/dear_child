/**
 * בניית וריאציות שאילתה לגיאוקודינג של כתובות ממאגרי הממשלה.
 *
 * במאגרים הרשמיים כתובות רבות רשומות בפורמט שלא תואם ל-OpenStreetMap, ולכן נכשלות בחיפוש הראשון:
 * - שם רחוב הפוך ("למדן יצחק" במקום "יצחק למדן").
 * - קיצורים ("שד חן", "סמ בן יהודה", "רח 11", "שכ גמשה").
 * - גרשיים בשמות ("בית\"ר עילית", "רי\"ז", "שז\"ר זלמן").
 * - מספר בית עם דירה/כניסה/אות ("13/2", "28 א", "22 א'", "0").
 *
 * הפונקציה מחזירה רשימה מסודרת לפי עדיפות: קודם וריאציות ברמת מספר בית (מדויקות),
 * ואחריהן fallback ברמת הרחוב בלבד (precision = 'street').
 */

export type GeocodeVariantPrecision = 'house' | 'street';

export interface GeocodeQueryVariant {
  query: string;
  precision: GeocodeVariantPrecision;
}

const STREET_PREFIX_EXPANSIONS: Array<[RegExp, string]> = [
  [/^שד['׳]?\s+/u, 'שדרות '],
  [/^סמ['׳]?\s+/u, 'סמטת '],
  [/^רח['׳]?\s+/u, 'רחוב '],
  [/^שכ['׳]?\s+/u, 'שכונת '],
  [/^כ['׳]\s+/u, 'כיכר '],
  [/^ככר\s+/u, 'כיכר '],
  [/^דר['׳]\s+/u, 'דרך '],
];

/** מילים שמתחילות שם רחוב ולכן היפוך מילים לא רלוונטי עבורן */
const NON_REVERSIBLE_FIRST_TOKENS = new Set([
  'שדרות',
  'סמטת',
  'רחוב',
  'שכונת',
  'כיכר',
  'דרך',
  'שביל',
  'מעלה',
  'משעול',
  'גן',
  'הר',
  'נחל',
  'עין',
  'בית',
  'כפר',
  'תל',
  'קרית',
  'קריית',
  'רמת',
  'גבעת',
]);

const QUOTES_RE = /["'״׳`]/gu;

function collapseSpaces(s: string): string {
  return s.replace(/\s+/gu, ' ').trim();
}

/** נרמול שם עיר: "תל אביב - יפו" → "תל אביב-יפו", הסרת גרשיים ("בית\"ר עילית" → "ביתר עילית"). */
export function normalizeCityForGeocode(city: string): string {
  return collapseSpaces(
    String(city || '')
      .replace(/\s*-\s*/gu, '-')
      .replace(QUOTES_RE, '')
  );
}

/** הרחבת קיצורים בתחילת שם הרחוב ("שד חן" → "שדרות חן"). */
export function expandStreetAbbreviations(street: string): string {
  let s = collapseSpaces(String(street || ''));
  for (const [re, replacement] of STREET_PREFIX_EXPANSIONS) {
    if (re.test(s)) {
      s = s.replace(re, replacement);
      break;
    }
  }
  return s;
}

/**
 * ניקוי מספר בית: לוקחים רק את המספר הראשי.
 * "13/2" → "13", "28 א" → "28", "22 א'" → "22", "12-14" → "12", "0" → "" (אין מספר).
 */
export function cleanHouseNumber(house: string | null | undefined): string {
  const m = String(house || '').match(/\d+/u);
  if (!m) return '';
  const n = Number(m[0]);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(n);
}

/** היפוך שם רחוב בן 2 מילים בפורמט "משפחה פרטי" → "פרטי משפחה". מחזיר null כשלא רלוונטי. */
export function reverseTwoWordStreet(street: string): string | null {
  const tokens = collapseSpaces(street).split(' ');
  if (tokens.length !== 2) return null;
  if (NON_REVERSIBLE_FIRST_TOKENS.has(tokens[0])) return null;
  if (/\d/u.test(street)) return null;
  return `${tokens[1]} ${tokens[0]}`;
}

/**
 * בניית רשימת וריאציות לשאילתת Nominatim (ללא כפילויות),
 * תוך דילוג על השאילתה המקורית שכבר נכשלה (alreadyTriedQuery).
 */
export function buildGeocodeQueryVariants(
  streetRaw: string,
  houseRaw: string | null | undefined,
  cityRaw: string,
  options: { alreadyTriedQuery?: string | null; maxVariants?: number } = {}
): GeocodeQueryVariant[] {
  const maxVariants = options.maxVariants ?? 6;
  const city = normalizeCityForGeocode(cityRaw);
  const house = cleanHouseNumber(houseRaw);
  const expanded = expandStreetAbbreviations(streetRaw);
  if (!expanded || expanded.length < 2 || !city) return [];
  // "שעב 1, שעב" — שם הרחוב הוא בעצם שם הישוב (אין כתובת אמיתית). חיפוש יחזיר רחוב בשם זהה בעיר אחרת.
  if (isStreetJustTheCityName(streetRaw, cityRaw)) return [];

  const streetForms: string[] = [expanded];
  const reversed = reverseTwoWordStreet(expanded);
  if (reversed) streetForms.push(reversed);
  const unquoted = collapseSpaces(expanded.replace(QUOTES_RE, ''));
  if (unquoted !== expanded && unquoted.length > 1) streetForms.push(unquoted);
  if (reversed) {
    const reversedUnquoted = collapseSpaces(reversed.replace(QUOTES_RE, ''));
    if (reversedUnquoted !== reversed) streetForms.push(reversedUnquoted);
  }

  const seen = new Set<string>();
  const skip = options.alreadyTriedQuery ? collapseSpaces(options.alreadyTriedQuery) : null;
  const out: GeocodeQueryVariant[] = [];
  const push = (query: string, precision: GeocodeVariantPrecision) => {
    const q = collapseSpaces(query);
    if (seen.has(q) || q === skip) return;
    seen.add(q);
    out.push({ query: q, precision });
  };

  if (house) {
    for (const st of streetForms) push(`${st} ${house}, ${city}, ישראל`, 'house');
  }
  for (const st of streetForms) push(`${st}, ${city}, ישראל`, house ? 'street' : 'house');

  return out.slice(0, maxVariants);
}

/** TRUE כששם הרחוב הרשום הוא בעצם שם הישוב (למשל "שעב" בשעב, "אום בטין" באום בטין). */
export function isStreetJustTheCityName(street: string, city: string): boolean {
  const norm = (s: string) => String(s || '').replace(/[\s\-–—"'״׳`()]/gu, '');
  const st = norm(street);
  return st.length > 0 && st === norm(city);
}

/** מרחק הברסיין בק״מ */
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

const SETTLEMENT_ADDRESS_FIELDS = ['city', 'town', 'village', 'hamlet', 'municipality'];

/** נרמול שם ישוב להשוואה: הסרת רווחים, מקפים וגרשיים ("תל אביב - יפו" == "תל אביב-יפו", "בית\"ר עילית" == "ביתר עילית") */
export function normalizeSettlementName(name: string): string {
  return String(name || '')
    .replace(/[\s\-–—"'״׳`()]/gu, '')
    .replace(/קריית/gu, 'קרית')
    .toLowerCase();
}

/**
 * בדיקה שתוצאת Nominatim נמצאת באותו ישוב שביקשנו.
 * Nominatim מחזיר לעתים רחוב בשם זהה בישוב שכן (למשל "למדן יצחק 18, תל אביב" ← הרצליה).
 * מחזיר null כשאין לתוצאה שדות ישוב כלל (ואז נסמכים על בדיקת מרחק בלבד).
 */
export function resultMatchesSettlement(
  address: Record<string, string> | undefined,
  requestedCity: string
): boolean | null {
  if (!address) return null;
  const candidates = SETTLEMENT_ADDRESS_FIELDS.map((f) => address[f]).filter(Boolean);
  if (candidates.length === 0) return null;
  const want = normalizeSettlementName(requestedCity);
  if (!want) return null;
  return candidates.some((c) => {
    const got = normalizeSettlementName(c);
    return got === want || (got.length >= 3 && want.includes(got)) || (want.length >= 3 && got.includes(want));
  });
}
