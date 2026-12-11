import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BenchmarkMetricDto,
  DaycareDetailDto,
} from '../../services/api-client';
import {
  computeDistanceMeters,
  formatDistanceAndWalkHe,
  GeoReferencePoint,
} from '../../utils/discovery-helpers';
import {
  formatHebrewSchoolYear,
  formatHebrewYearShort,
  getActiveSchoolYear,
} from '../../utils/school-years';
import { formatCompactAgeRange } from '../shell/DaycareListTable';
import { useModalDismiss } from '../shell/useModalDismiss';
import { HeartIcon } from '../shell/HeartIcon';

interface DaycareProfileModalProps {
  daycare: DaycareDetailDto | null;
  isSaved?: boolean;
  onToggleSave?: () => void;
  hasPrev?: boolean;
  hasNext?: boolean;
  positionLabel?: string | null;
  onNavigatePrev?: () => void;
  onNavigateNext?: () => void;
  referencePoint?: GeoReferencePoint | null;
  onClose: () => void;
  onOpenReportModal: (
    daycare: DaycareDetailDto,
    initialWithdrawMode?: boolean
  ) => void;
  onOpenCorrectionModal: (daycare: DaycareDetailDto) => void;
}

function buildGoogleMapsUrl(daycare: DaycareDetailDto): string {
  const query = daycare.address?.trim()
    ? `${daycare.name}, ${daycare.address}`
    : `${daycare.lat},${daycare.lon}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function formatHeadlinePriceClean(daycare: DaycareDetailDto): string {
  const fallbackReport = daycare.individual_reports?.[0];
  const effectivePrice =
    daycare.headline_price_nis ?? fallbackReport?.monthly_price_nis ?? null;

  if (effectivePrice === null) {
    return 'טרם דווח מחיר';
  }

  const effectiveYear =
    daycare.headline_price_nis !== null
      ? daycare.school_year
      : fallbackReport?.school_year ?? daycare.school_year;
  const activeYear = getActiveSchoolYear();
  const yearSuffix =
    effectiveYear && effectiveYear !== activeYear
      ? ` (${formatHebrewYearShort(effectiveYear)})`
      : '';

  if (
    daycare.display_mode === 'range' &&
    daycare.min_price_nis !== null &&
    daycare.max_price_nis !== null &&
    daycare.min_price_nis !== daycare.max_price_nis
  ) {
    return `₪${daycare.min_price_nis.toLocaleString()}–${daycare.max_price_nis.toLocaleString()} / חודש${yearSuffix}`;
  }
  return `₪${effectivePrice.toLocaleString()} / חודש${yearSuffix}`;
}

function formatShortTrustTag(daycare: DaycareDetailDto): string | null {
  const reportsCount = Math.max(
    daycare.active_reports_count,
    daycare.individual_reports?.length || 0
  );
  if (reportsCount === 0) {
    return null;
  }
  if (daycare.display_mode === 'range') {
    return `⚠️ ${reportsCount} דיווחים (טווח)`;
  }
  if (reportsCount >= 2) {
    return `✓ ${reportsCount} דיווחים`;
  }
  return 'דיווח בודד';
}

function formatSizeBucketShort(bucket?: string): string {
  switch (bucket) {
    case '7_or_more':
      return '7+';
    case 'up_to_6':
      return '≤6';
    case '11_or_more':
      return '11+';
    case 'up_to_10':
      return '≤10';
    default:
      return '—';
  }
}

function formatShortBenchmarkLabel(bm: BenchmarkMetricDto): string {
  switch (bm.scope) {
    case 'radius_1km':
      return 'שכונה (עד 1 ק״מ)';
    case 'city_all_same_track':
      return 'כלל היישוב';
    case 'city_similar_params':
      return 'גנים דומים בעיר';
    default:
      return bm.label_he;
  }
}

function formatShortBenchmarkDiff(bm: BenchmarkMetricDto): React.ReactNode {
  if (bm.diff_nis === null || bm.diff_pct === null) {
    return bm.comparison_text_he;
  }
  if (bm.diff_nis === 0) {
    return 'זהה לחציון';
  }
  const absNis = Math.abs(bm.diff_nis).toLocaleString();
  const signPct = bm.diff_pct > 0 ? `+${bm.diff_pct}%` : `${bm.diff_pct}%`;
  return (
    <>
      {bm.diff_nis < 0 ? 'זול ב-' : 'יקר ב-'}
      <span dir="ltr" className="bidi-num">
        ₪{absNis} ({signPct})
      </span>
    </>
  );
}

/**
 * כרטיס הגן המלא של "ילדי היקר" — נקי, תמציתי ונגיש להורים:
 * - כותרת עם תגיות קומפקטיות, כתובת לחיצה ל-Google Maps, טלפון לחיוג ופרטי רישוי מתקפלים
 * - מחיר חודשי ושכבות גיל (ללא ז'רגון IQR)
 * - השוואה פשוטה לאזור ולמעון מפוקח (ללא N=/IQR)
 * - היסטוריית מחירים רב-שנתית (מוצגת כשיש 2+ שנים)
 * - פירוט דיווחי הורים באקורדיון סגור כברירת מחדל + שורת פעולות אחידה בתחתית
 */
export const DaycareProfileModal: React.FC<DaycareProfileModalProps> = ({
  daycare,
  isSaved = false,
  onToggleSave,
  hasPrev = false,
  hasNext = false,
  positionLabel = null,
  onNavigatePrev,
  onNavigateNext,
  referencePoint = null,
  onClose,
  onOpenReportModal,
  onOpenCorrectionModal,
}) => {
  const [copiedShare, setCopiedShare] = useState(false);
  const [showRegulatoryInfo, setShowRegulatoryInfo] = useState(false);
  const [showReportsTable, setShowReportsTable] = useState(false);

  // היסטוריית מחירים: ברירת מחדל לקבוצת הגיל העשירה ביותר בשנים + סינון שנים
  const [historyAgeFilter, setHistoryAgeFilter] = useState<string>('');
  const [historySelectedYears, setHistorySelectedYears] = useState<number[]>([]);
  const [historyYearMenuOpen, setHistoryYearMenuOpen] = useState(false);
  const historyYearBtnRef = useRef<HTMLButtonElement | null>(null);
  const historyYearMenuRef = useRef<HTMLDivElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; ignore: boolean } | null>(
    null
  );

  // סינון ומיון מובנים (Built-in) בכותרות העמודות של טבלת דיווחי ההורים
  type ReportColKey =
    | 'year'
    | 'age'
    | 'price'
    | 'friday'
    | 'nutrition'
    | 'shelter'
    | 'cameras';
  const [reportSort, setReportSort] = useState<{
    col: 'year' | 'age' | 'price';
    dir: 'asc' | 'desc';
  }>({ col: 'year', dir: 'desc' });
  const [reportColFilters, setReportColFilters] = useState<{
    year: string[];
    age: string[];
    friday: string[];
    nutrition: string[];
    shelter: string[];
    cameras: string[];
  }>({
    year: [],
    age: [],
    friday: [],
    nutrition: [],
    shelter: [],
    cameras: [],
  });
  const [reportPriceMin, setReportPriceMin] = useState<string>('');
  const [reportPriceMax, setReportPriceMax] = useState<string>('');
  const [openReportColMenu, setOpenReportColMenu] = useState<{
    col: ReportColKey;
    top: number;
    left: number;
  } | null>(null);
  const reportColMenuRef = useRef<HTMLDivElement | null>(null);
  const openReportColBtnRef = useRef<HTMLButtonElement | null>(null);
  const profileScrollBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setCopiedShare(false);
    setShowRegulatoryInfo(false);
    setShowReportsTable(false);
    setHistoryAgeFilter('');
    setHistorySelectedYears([]);
    setHistoryYearMenuOpen(false);
    setReportSort({ col: 'year', dir: 'desc' });
    setReportColFilters({
      year: [],
      age: [],
      friday: [],
      nutrition: [],
      shelter: [],
      cameras: [],
    });
    setReportPriceMin('');
    setReportPriceMax('');
    setOpenReportColMenu(null);
    openReportColBtnRef.current = null;
  }, [daycare?.id]);

  // סגירת תפריטי עמודה / סינון היסטוריה בלחיצה בחוץ או Esc; בגלילה מצמידים מחדש לכותרת במקום לסגור בטעות בעת שינוי גובה טבלה
  useEffect(() => {
    if (!openReportColMenu && !historyYearMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (
        openReportColMenu &&
        !reportColMenuRef.current?.contains(target) &&
        !(target instanceof Element && target.closest('.report-col-header-btn'))
      ) {
        setOpenReportColMenu(null);
      }
      if (
        historyYearMenuOpen &&
        !historyYearMenuRef.current?.contains(target) &&
        !historyYearBtnRef.current?.contains(target)
      ) {
        setHistoryYearMenuOpen(false);
      }
    };
    const handleScrollReposition = () => {
      if (openReportColMenu && openReportColBtnRef.current) {
        const btn = openReportColBtnRef.current;
        if (!btn.isConnected) {
          setOpenReportColMenu(null);
          return;
        }
        const rect = btn.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > window.innerHeight) {
          setOpenReportColMenu(null);
          return;
        }
        const popW = 204;
        let left = rect.right - popW;
        if (left < 10) left = 10;
        if (left + popW > window.innerWidth - 10) {
          left = Math.max(10, window.innerWidth - popW - 10);
        }
        const top = Math.min(
          rect.bottom + 4,
          Math.max(12, window.innerHeight - 250)
        );
        setOpenReportColMenu((prev) =>
          prev ? { ...prev, top, left } : null
        );
      }
    };
    const handleUserScrollClose = () => {
      setOpenReportColMenu(null);
      setHistoryYearMenuOpen(false);
    };
    const scrollEl = profileScrollBodyRef.current;
    document.addEventListener('mousedown', handleOutside);
    scrollEl?.addEventListener('scroll', handleScrollReposition, { passive: true });
    scrollEl?.addEventListener('wheel', handleUserScrollClose, { passive: true });
    scrollEl?.addEventListener('touchmove', handleUserScrollClose, { passive: true });
    window.addEventListener('resize', handleScrollReposition);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      scrollEl?.removeEventListener('scroll', handleScrollReposition);
      scrollEl?.removeEventListener('wheel', handleUserScrollClose);
      scrollEl?.removeEventListener('touchmove', handleUserScrollClose);
      window.removeEventListener('resize', handleScrollReposition);
    };
  }, [openReportColMenu?.col, historyYearMenuOpen]);

  // עדכון מיקום אוטומטי של חלונית סינון העמודה כשהטבלה משנה גודל לאחר בחירת פילטר
  useEffect(() => {
    if (!openReportColMenu || !openReportColBtnRef.current) return;
    const rafId = window.requestAnimationFrame(() => {
      const btn = openReportColBtnRef.current;
      if (!btn || !btn.isConnected) return;
      const rect = btn.getBoundingClientRect();
      const popW = 204;
      let left = rect.right - popW;
      if (left < 10) left = 10;
      if (left + popW > window.innerWidth - 10) {
        left = Math.max(10, window.innerWidth - popW - 10);
      }
      const top = Math.min(
        rect.bottom + 4,
        Math.max(12, window.innerHeight - 250)
      );
      setOpenReportColMenu((prev) =>
        prev && (Math.abs(prev.top - top) > 1 || Math.abs(prev.left - left) > 1)
          ? { ...prev, top, left }
          : prev
      );
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    openReportColMenu?.col,
    reportColFilters,
    reportPriceMin,
    reportPriceMax,
    reportSort,
  ]);

  // ניווט מהיר במקלדת ב-RTL בין גנים ברשימה הפעילה: ArrowRight = הקודם, ArrowLeft = הבא
  useEffect(() => {
    if (!daycare || (!onNavigatePrev && !onNavigateNext)) return;
    const handleKeyNav = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight' && hasPrev && onNavigatePrev) {
        e.preventDefault();
        onNavigatePrev();
      } else if (e.key === 'ArrowLeft' && hasNext && onNavigateNext) {
        e.preventDefault();
        onNavigateNext();
      }
    };
    window.addEventListener('keydown', handleKeyNav);
    return () => window.removeEventListener('keydown', handleKeyNav);
  }, [daycare, hasPrev, hasNext, onNavigatePrev, onNavigateNext]);

  useModalDismiss(daycare !== null, onClose);

  if (!daycare) return null;

  const priceCohorts = daycare.price_cohorts || [];
  const relativeBenchmarks = daycare.relative_benchmarks || [];
  const yoyHistory = daycare.yoy_price_history || [];
  const individualReports = daycare.individual_reports || [];
  const regulatedComparison = daycare.regulated_benchmark_comparison;

  const compactAge = formatCompactAgeRange(
    daycare.target_age_groups,
    daycare.age_group_label_he
  );
  const shortTrustTag = formatShortTrustTag(daycare);

  const officialMetaItems: { label: string; value: string }[] = [];
  if (daycare.ministry_edu_symbol) {
    officialMetaItems.push({
      label: 'סמל משרד החינוך',
      value: daycare.ministry_edu_symbol,
    });
  }
  if (daycare.labor_Cross_symbol) {
    officialMetaItems.push({
      label: 'סמל משרד העבודה',
      value: daycare.labor_Cross_symbol,
    });
  }
  if (daycare.operator_name) {
    officialMetaItems.push({
      label: 'מפעיל',
      value: daycare.operator_name,
    });
  }
  if (daycare.official_capacity) {
    officialMetaItems.push({
      label: 'קיבולת תקנית',
      value: String(daycare.official_capacity),
    });
  }

  const latestDetailedReport = individualReports.find(
    (r) =>
      r.start_time_weekday ||
      r.includes_friday !== null ||
      r.includes_nutrition !== null
  );
  const weekdayHoursText =
    latestDetailedReport?.start_time_weekday &&
    latestDetailedReport?.end_time_weekday
      ? `${latestDetailedReport.start_time_weekday}–${latestDetailedReport.end_time_weekday}`
      : 'טרם דווח';
  const fridayText =
    latestDetailedReport?.includes_friday === true
      ? `${latestDetailedReport.friday_start_time || '07:30'}–${latestDetailedReport.friday_end_time || '12:30'}`
      : latestDetailedReport?.includes_friday === false
        ? 'ללא ימי שישי'
        : 'טרם דווח';
  const nutritionText =
    latestDetailedReport?.includes_nutrition === true
      ? '✓'
      : latestDetailedReport?.includes_nutrition === false
        ? '✗'
        : 'טרם דווח';
  const shelterText =
    daycare.shelter_status === 'yes'
      ? '✓'
      : daycare.shelter_status === 'no'
        ? '✗'
        : 'טרם דווח';
  const isOnly3To6 =
    daycare.target_age_groups.length > 0 &&
    daycare.target_age_groups.every((g) => g === '3_6');
  const camerasText =
    daycare.cameras_0_3_status === 'yes'
      ? '✓'
      : daycare.cameras_0_3_status === 'no'
        ? '✗'
        : 'טרם דווח';

  const showRegulatedGap =
    !daycare.is_subsidized &&
    daycare.headline_price_nis !== null &&
    regulatedComparison &&
    regulatedComparison.regulated_symbol_max_price_nis > 0 &&
    daycare.headline_price_nis >
      regulatedComparison.regulated_symbol_max_price_nis;

  const monthlyRegulatedGap = showRegulatedGap
    ? (daycare.headline_price_nis as number) -
      regulatedComparison.regulated_symbol_max_price_nis
    : 0;
  const annualRegulatedGap =
    regulatedComparison?.annual_gap_11_months_nis || monthlyRegulatedGap * 11;

  const maxHistoryPrice = Math.max(
    ...yoyHistory.map((h) => h.median_price_nis),
    6500
  );

  const handleShareDaycare = async () => {
    const shareUrl = `${window.location.origin}/?daycare=${encodeURIComponent(daycare.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${daycare.name} — ילדי היקר`,
          text: `${daycare.name} (${daycare.address}) — ${daycare.price_formatted_he}`,
          url: shareUrl,
        });
        return;
      } catch {
        // cancelled
      }
    }
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = shareUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    }
  };

  return (
    <div
      className="app-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="daycare-profile-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="profile-modal-card profile-modal-with-sticky-footer"
        onTouchStart={(e) => {
          const t = e.touches[0];
          const targetEl = e.target instanceof HTMLElement ? e.target : null;
          const inHorizScroll = Boolean(
            targetEl?.closest('.reports-table-scroll-wrap, input, select, textarea')
          );
          swipeStartRef.current = t
            ? { x: t.clientX, y: t.clientY, ignore: inHorizScroll }
            : null;
        }}
        onTouchEnd={(e) => {
          const st = swipeStartRef.current;
          swipeStartRef.current = null;
          const end = e.changedTouches[0];
          if (!st || st.ignore || !end) return;
          const dx = end.clientX - st.x;
          const dy = end.clientY - st.y;
          if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.6) {
            if (dx > 0 && hasNext && onNavigateNext) {
              onNavigateNext();
            } else if (dx < 0 && hasPrev && onNavigatePrev) {
              onNavigatePrev();
            }
          }
        }}
      >
        <div className="profile-modal-scroll-body" ref={profileScrollBodyRef}>
          {/* כפתור סגירה ✕ בלבד נשאר דביק (sticky) בזמן גלילה; שאר כפתורי הניווט והשמירה נגללים עם ראש הכרטיס */}
          <div className="profile-sticky-close-only">
            <button
              type="button"
              className="modal-close-x-top"
              aria-label="סגירת כרטיס הגן"
              onClick={onClose}
            >
              ✕
            </button>
          </div>

          <div className="profile-top-controls-row">
            <div className="profile-top-start-slot">
              {onToggleSave && (
                <button
                  type="button"
                  className={`profile-save-icon-btn ${isSaved ? 'saved' : ''}`}
                  aria-label={isSaved ? 'הסרה מהמועדפים' : 'שמירה במועדפים'}
                  title={isSaved ? 'הסרה מהמועדפים' : 'שמירה במועדפים'}
                  aria-pressed={isSaved}
                  onClick={onToggleSave}
                >
                  <HeartIcon filled={isSaved} size={17} />
                </button>
              )}
              <button
                type="button"
                className={`profile-share-icon-btn ${copiedShare ? 'copied' : ''}`}
                aria-label="שיתוף"
                title={copiedShare ? 'הקישור הועתק!' : 'שיתוף כרטיס הגן'}
                onClick={handleShareDaycare}
              >
                {copiedShare ? (
                  '✓'
                ) : (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                )}
              </button>
            </div>

            <div className="profile-top-center-slot">
              {(onNavigatePrev || onNavigateNext) && (
                <div
                  className="profile-seq-nav"
                  role="group"
                  aria-label="דפדוף בין מסגרות ברשימה"
                >
                  <button
                    type="button"
                    className="profile-seq-btn"
                    aria-label="המסגרת הקודמת"
                    disabled={!hasPrev}
                    onClick={onNavigatePrev}
                  >
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="9 6 15 12 9 18" />
                    </svg>
                    <span>הקודם</span>
                  </button>
                  {positionLabel && (
                    <span className="profile-seq-counter">{positionLabel}</span>
                  )}
                  <button
                    type="button"
                    className="profile-seq-btn"
                    aria-label="המסגרת הבאה"
                    disabled={!hasNext}
                    onClick={onNavigateNext}
                  >
                    <span>הבא</span>
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="15 6 9 12 15 18" />
                    </svg>
                  </button>
                </div>
              )}
            </div>

            <div className="profile-top-end-spacer" aria-hidden="true" />
          </div>

        {/* 1. כותרת המסגרת: שם הגן במרכז, תגיות משמאל ללא חפיפה, Google Maps, Street View, טלפון ופרטי מוסד */}
        <header className="profile-block profile-header-block centered-header">
          <div className="profile-header-top-grid">
            <div className="profile-header-spacer" aria-hidden="true" />
            <h2 id="daycare-profile-title" className="profile-main-title">
              {daycare.name}
            </h2>
            <div className="profile-header-top-left-badges">
              {daycare.is_subsidized &&
              daycare.license_status === 'symbol_recognized' ? (
                <span className="subsidized-inline-tag">מסובסד</span>
              ) : (
                <>
                  <span
                    className={`status-pill-badge ${daycare.license_icon_code}`}
                  >
                    {daycare.license_status_label_he}
                  </span>
                  {daycare.is_subsidized && (
                    <span className="subsidized-inline-tag">מסובסד</span>
                  )}
                </>
              )}
            </div>
          </div>

          <p className="profile-sub-address centered-row">
            <a
              href={buildGoogleMapsUrl(daycare)}
              target="_blank"
              rel="noopener noreferrer"
              className="quick-action-link"
              title="פתיחה ב-Google Maps"
            >
              📍 {daycare.address} ↗
              {daycare.is_location_approximated && (
                <span
                  className="approx-location-badge"
                  title="הכתובת במאגר הרשמי חלקית או לא אותרה במדויק, ולכן הסיכה במפה ממוקמת במרכז הרחוב או היישוב"
                  data-testid="approx-location-badge"
                >
                  מיקום משוער
                </span>
              )}
            </a>
            {daycare.phone_official && (
              <>
                <span className="profile-sub-sep" aria-hidden="true">
                  {' · '}
                </span>
                <a
                  href={`tel:${daycare.phone_official}`}
                  className="quick-action-link"
                >
                  📞 {daycare.phone_official}
                </a>
              </>
            )}
            {referencePoint && (
              <>
                <span className="profile-sub-sep" aria-hidden="true">
                  {' · '}
                </span>
                <span className="profile-distance-pill">
                  {formatDistanceAndWalkHe(
                    computeDistanceMeters(
                      referencePoint.lat,
                      referencePoint.lon,
                      daycare.lat,
                      daycare.lon
                    )
                  )}
                </span>
              </>
            )}
          </p>

          {daycare.has_active_stop_order && (
            <div className="stop-order-alert" role="alert">
              ⚠️ אזהרה רשמית: למסגרת זו קיים צו הפסקה מנהלי פעיל במרשם משרד
              החינוך.
            </div>
          )}

          {daycare.has_official_sanction && (
            <div className="sanction-alert" role="alert">
              <strong>⚠️ עיצום כספי רשמי (משרד החינוך)</strong>
              {daycare.official_sanction_date
                ? ` · ${daycare.official_sanction_date}`
                : ''}
              {daycare.official_sanction_text
                ? `: ${daycare.official_sanction_text}`
                : ''}
            </div>
          )}

          {(daycare.license_status_label_he ||
            officialMetaItems.length > 0 ||
            daycare.operator_corp_id ||
            daycare.official_last_checked_at) && (
            <div className="profile-regulatory-toggle-wrap centered-toggle">
              <button
                type="button"
                className="profile-subtle-toggle-btn"
                aria-expanded={showRegulatoryInfo}
                onClick={() => setShowRegulatoryInfo((v) => !v)}
              >
                ℹ️ פרטי רישוי {showRegulatoryInfo ? '▴' : '▾'}
              </button>
              {showRegulatoryInfo && (
                <div className="regulatory-context-box">
                  <div className="regulatory-meta-list">
                    {daycare.license_status_label_he && (
                      <div>
                        <strong>סטטוס רישוי:</strong>{' '}
                        {daycare.license_status_label_he}
                      </div>
                    )}
                    {officialMetaItems.map((meta) => (
                      <div key={meta.label}>
                        <strong>{meta.label}:</strong> {meta.value}
                      </div>
                    ))}
                    {daycare.operator_corp_id && (
                      <div>
                        <strong>ח.פ. / ע״ר תאגיד:</strong>{' '}
                        {daycare.operator_corp_id}
                      </div>
                    )}
                    {daycare.official_last_checked_at && (
                      <div>
                        <strong>בדיקה אחרונה במרשם:</strong>{' '}
                        {daycare.official_last_checked_at}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </header>

        {/* 2. מחיר חודשי ושכבות גיל */}
        <section className="profile-block" aria-label="מחיר חודשי">
          <div className="block-header-row">
            <h3 className="block-title">💰 מחיר חודשי</h3>
            {shortTrustTag && (
              <span className="trust-tier-tag">{shortTrustTag}</span>
            )}
          </div>

          <div className="headline-price-banner">
            <div className="headline-price-value">
              {formatHeadlinePriceClean(daycare)}
            </div>
            {daycare.headline_price_nis === null &&
              (!daycare.individual_reports ||
                daycare.individual_reports.length === 0) && (
                <div className="cold-start-cta-row">
                  <button
                    type="button"
                    className="cold-start-cta-btn"
                    aria-label="היו הראשונים לדווח מחיר"
                    onClick={() => onOpenReportModal(daycare, false)}
                  >
                    ➕ היו הראשונים לדווח (30 שנ׳)
                  </button>
                </div>
              )}
          </div>

          {priceCohorts.length > 1 && (
            <div className="cohorts-grid">
              {priceCohorts.map((cohort, idx) => (
                <div key={idx} className="cohort-card">
                  <div className="cohort-card-top">
                    <strong className="cohort-age-badge">
                      {formatCompactAgeRange(
                        [cohort.age_group],
                        cohort.age_group_label_he
                      )}
                    </strong>
                    <span
                      className="cohort-year-chip"
                      title={cohort.school_year_label}
                    >
                      {formatHebrewYearShort(cohort.school_year)}
                    </span>
                  </div>
                  <div className="cohort-price-text">
                    {cohort.display_mode === 'range' &&
                    cohort.min_price_nis &&
                    cohort.max_price_nis
                      ? `₪${cohort.min_price_nis.toLocaleString()}–${cohort.max_price_nis.toLocaleString()}`
                      : cohort.headline_price_nis !== null
                        ? `₪${cohort.headline_price_nis.toLocaleString()}`
                        : 'טרם דווח'}
                  </div>
                  <div className="cohort-tags-row">
                    <span>
                      {cohort.active_reports_count === 1
                        ? 'דיווח 1'
                        : `${cohort.active_reports_count} דיווחים`}
                    </span>
                    {cohort.includes_friday !== null && (
                      <span>
                        · {cohort.includes_friday ? '📅 שישי' : 'א׳–ה׳'}
                      </span>
                    )}
                    {cohort.includes_nutrition !== null && (
                      <span>
                        · {cohort.includes_nutrition ? '🍽️ הזנה' : 'ללא הזנה'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {daycare.regulated_benchmark && (
            <div
              className={`regulated-benchmark-box kind-${daycare.regulated_benchmark.kind}`}
              aria-label="תעריף ממשלתי מפוקח להשוואה"
            >
              {daycare.regulated_benchmark.kind === 'symbol_regulated' &&
                daycare.regulated_benchmark.symbol_tiers && (
                  <>
                    <div className="regulated-bench-header">
                      <span className="regulated-bench-title">
                        🏛️ {daycare.regulated_benchmark.title_he}
                      </span>
                    </div>
                    <div className="regulated-tiers-grid">
                      {daycare.regulated_benchmark.symbol_tiers.map((tier) => (
                        <div key={tier.age_group} className="regulated-tier-chip">
                          <span className="regulated-tier-label">{tier.label_he}</span>
                          <strong className="regulated-tier-price">
                            ₪{tier.monthly_max_nis.toLocaleString()}
                          </strong>
                        </div>
                      ))}
                    </div>
                    <div className="regulated-bench-footer">
                      <span>{daycare.regulated_benchmark.subtitle_he}</span>{' '}
                      <a
                        href={daycare.regulated_benchmark.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="regulated-bench-link"
                      >
                        {daycare.regulated_benchmark.source_label_he} ↗
                      </a>
                    </div>
                  </>
                )}

              {daycare.regulated_benchmark.kind === 'municipal_kindergarten' &&
                daycare.regulated_benchmark.municipal_info && (
                  <>
                    <div className="regulated-bench-header">
                      <span className="regulated-bench-title">
                        🏛️ {daycare.regulated_benchmark.title_he}
                      </span>
                    </div>
                    <div className="regulated-municipal-rows">
                      <div className="regulated-municipal-row">
                        <span className="regulated-mun-badge">חינם</span>
                        <span>
                          {daycare.regulated_benchmark.municipal_info.morning_label_he}
                        </span>
                      </div>
                      <div className="regulated-municipal-row">
                        <span className="regulated-mun-badge tzaharon">צהרון</span>
                        <span>
                          <strong>
                            {daycare.regulated_benchmark.municipal_info.tzaharon_label_he}:
                          </strong>{' '}
                          {daycare.regulated_benchmark.municipal_info.tzaharon_range_he}
                        </span>
                      </div>
                    </div>
                    <div className="regulated-bench-footer">
                      <span>{daycare.regulated_benchmark.subtitle_he}</span>{' '}
                      <a
                        href={daycare.regulated_benchmark.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="regulated-bench-link"
                      >
                        {daycare.regulated_benchmark.source_label_he} ↗
                      </a>
                    </div>
                  </>
                )}

              {daycare.regulated_benchmark.kind === 'private_reference' &&
                daycare.regulated_benchmark.private_gap && (
                  <div className="regulated-private-gap-bar">
                    <div className="regulated-private-gap-main">
                      <span>
                        ⚖️ פער מול מעון סמל מפוקח (
                        {daycare.regulated_benchmark.private_gap.matched_age_label_he}
                        {' · '}₪
                        {daycare.regulated_benchmark.private_gap.regulated_monthly_nis.toLocaleString()}
                        ):
                      </span>{' '}
                      <strong
                        className={`regulated-gap-val ${
                          daycare.regulated_benchmark.private_gap.monthly_diff_nis > 0
                            ? 'higher'
                            : 'lower'
                        }`}
                      >
                        <span className="bidi-num">
                          {daycare.regulated_benchmark.private_gap.monthly_diff_nis > 0
                            ? `+₪${daycare.regulated_benchmark.private_gap.monthly_diff_nis.toLocaleString()}`
                            : daycare.regulated_benchmark.private_gap.monthly_diff_nis < 0
                              ? `-₪${Math.abs(daycare.regulated_benchmark.private_gap.monthly_diff_nis).toLocaleString()}`
                              : '₪0'}
                        </span>{' '}
                        לחודש
                        {daycare.regulated_benchmark.private_gap.annual_diff_nis !== 0 && (
                          <>
                            {' '}
                            (
                            <span className="bidi-num">
                              {daycare.regulated_benchmark.private_gap.annual_diff_nis > 0
                                ? `+₪${daycare.regulated_benchmark.private_gap.annual_diff_nis.toLocaleString()}`
                                : `-₪${Math.abs(daycare.regulated_benchmark.private_gap.annual_diff_nis).toLocaleString()}`}
                            </span>{' '}
                            לשנה)
                          </>
                        )}
                      </strong>
                    </div>
                  </div>
                )}
            </div>
          )}
        </section>

        {/* 2ב. פרטי המסגרת, שעות פעילות ומאפייני בטיחות */}
        <section
          className="profile-block"
          aria-label="פרטי המסגרת, שעות פעילות ומאפייני בטיחות"
        >
          <h3 className="block-title">📋 פרטי המסגרת והפעילות</h3>
          <div
            className="profile-facts-grid"
            aria-label="שעות פעילות ומאפייני בטיחות"
          >
            <div className="profile-fact-tile" title={daycare.age_group_label_he}>
              <span className="fact-label">👶 גילאים</span>
              <strong className="fact-value fact-value-ltr">
                {compactAge}
              </strong>
            </div>
            <div className="profile-fact-tile">
              <span className="fact-label">🕒 שעות א׳–ה׳</span>
              <strong
                className={`fact-value ${weekdayHoursText === 'טרם דווח' ? 'muted' : 'fact-value-ltr'}`}
              >
                {weekdayHoursText}
              </strong>
            </div>
            <div className="profile-fact-tile">
              <span className="fact-label">📅 ימי שישי</span>
              <strong
                className={`fact-value ${fridayText === 'טרם דווח' ? 'muted' : fridayText.includes('–') ? 'fact-value-ltr' : ''}`}
              >
                {fridayText}
              </strong>
            </div>
            <div className="profile-fact-tile">
              <span className="fact-label">🍽️ הזנה</span>
              <strong
                className={`fact-value ${nutritionText === 'טרם דווח' ? 'muted' : nutritionText === '✓' ? 'fact-yes' : 'fact-no'}`}
                title={
                  nutritionText === '✓'
                    ? 'כולל הזנה'
                    : nutritionText === '✗'
                      ? 'ללא הזנה'
                      : undefined
                }
              >
                {nutritionText}
              </strong>
            </div>
            <div className="profile-fact-tile">
              <span className="fact-label">🛡️ ממ״ד / מקלט</span>
              <strong
                className={`fact-value ${shelterText === 'טרם דווח' ? 'muted' : shelterText === '✓' ? 'fact-yes' : 'fact-no'}`}
                title={
                  shelterText === '✓'
                    ? 'יש ממ״ד / מקלט תקני'
                    : shelterText === '✗'
                      ? 'אין ממ״ד / מקלט תקני'
                      : undefined
                }
              >
                {shelterText}
              </strong>
            </div>
            {!isOnly3To6 && (
              <div className="profile-fact-tile">
                <span className="fact-label">📹 מצלמות</span>
                <strong
                  className={`fact-value ${camerasText === 'טרם דווח' ? 'muted' : camerasText === '✓' ? 'fact-yes' : 'fact-no'}`}
                  title={
                    camerasText === '✓'
                      ? 'יש מצלמות'
                      : camerasText === '✗'
                        ? 'אין מצלמות'
                        : undefined
                  }
                >
                  {camerasText}
                </strong>
              </div>
            )}
          </div>
        </section>

        {/* 3. השוואה לאזור ולמעון מפוקח */}
        {(relativeBenchmarks.length > 0 || showRegulatedGap) && (
          <section className="profile-block" aria-label="השוואת מחיר לאזור">
            <h3 className="block-title">📊 איך המחיר ביחס לאזור?</h3>

            {relativeBenchmarks.length > 0 && (
              <div className="benchmarks-list">
                {relativeBenchmarks.map((bm) => (
                  <div key={bm.scope} className="benchmark-row-card">
                    <div className="bm-label-col">
                      <strong>{formatShortBenchmarkLabel(bm)}</strong>
                      {bm.median_price_nis !== null && (
                        <span className="bm-sample-meta">
                          חציון ₪{bm.median_price_nis.toLocaleString()} (
                          {bm.sample_daycares_count} גנים)
                        </span>
                      )}
                    </div>
                    <div className="bm-value-col">
                      <span
                        className={`bm-diff-badge ${
                          bm.diff_nis !== null && bm.diff_nis < 0
                            ? 'diff-cheaper'
                            : bm.diff_nis !== null && bm.diff_nis > 0
                              ? 'diff-pricier'
                              : 'diff-neutral'
                        }`}
                      >
                        {formatShortBenchmarkDiff(bm)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {showRegulatedGap && (
              <div className="regulated-comparison-box">
                🛡️ מעון מפוקח עולה עד{' '}
                <strong>
                  ₪
                  {regulatedComparison.regulated_symbol_max_price_nis.toLocaleString()}
                  /חודש
                </strong>{' '}
                — פער של{' '}
                <strong>₪{monthlyRegulatedGap.toLocaleString()} לחודש</strong> (
                <strong>₪{annualRegulatedGap.toLocaleString()} בשנה</strong>).
              </div>
            )}
          </section>
        )}

        {/* 4. היסטוריית מחירים: טאבים לפי גיל, שנים חסרות בציר רציף, סינון שנים ותצוגת שורה אחת קומפקטית במובייל */}
        {yoyHistory.length >= 2 && (() => {
          const ageGroupYearCounts = new Map<string, number>();
          yoyHistory.forEach((p) => {
            ageGroupYearCounts.set(
              p.age_group,
              (ageGroupYearCounts.get(p.age_group) || 0) + 1
            );
          });
          const historyAgeGroups = Array.from(ageGroupYearCounts.keys()).sort(
            (a, b) =>
              (ageGroupYearCounts.get(b) || 0) - (ageGroupYearCounts.get(a) || 0)
          );
          const defaultAgeGroup = historyAgeGroups[0] || 'all';
          const effectiveAgeFilter =
            historyAgeFilter &&
            (historyAgeFilter === 'all' ||
              historyAgeGroups.includes(historyAgeFilter))
              ? historyAgeFilter
              : defaultAgeGroup;

          const baseAgePoints =
            effectiveAgeFilter === 'all'
              ? yoyHistory
              : yoyHistory.filter((p) => p.age_group === effectiveAgeFilter);

          const allTimelineYears: number[] = [];
          if (baseAgePoints.length > 0) {
            const minYr = Math.min(...baseAgePoints.map((p) => p.school_year));
            const maxYr = Math.max(...baseAgePoints.map((p) => p.school_year));
            for (let yr = maxYr; yr >= minYr; yr -= 1) {
              allTimelineYears.push(yr);
            }
          }

          const activeYearsSet =
            historySelectedYears.length > 0
              ? new Set(historySelectedYears)
              : null;

          type HistoryRenderRow =
            | {
                kind: 'data';
                key: string;
                schoolYear: number;
                ageGroup: string;
                reportsCount: number;
                medianPriceNis: number;
                deltaNis: number | null;
                deltaPct: number | null;
              }
            | {
                kind: 'missing';
                key: string;
                schoolYear: number;
              };

          const renderRows: HistoryRenderRow[] = [];
          if (effectiveAgeFilter === 'all') {
            const byYear = new Map<number, typeof baseAgePoints>();
            baseAgePoints.forEach((p) => {
              const arr = byYear.get(p.school_year) || [];
              arr.push(p);
              byYear.set(p.school_year, arr);
            });
            for (const yr of allTimelineYears) {
              if (activeYearsSet && !activeYearsSet.has(yr)) continue;
              const pts = byYear.get(yr);
              if (!pts || pts.length === 0) {
                renderRows.push({
                  kind: 'missing',
                  key: `missing-${yr}`,
                  schoolYear: yr,
                });
              } else {
                pts
                  .slice()
                  .sort((a, b) => a.age_group.localeCompare(b.age_group))
                  .forEach((p) => {
                    renderRows.push({
                      kind: 'data',
                      key: `${p.school_year}-${p.age_group}`,
                      schoolYear: p.school_year,
                      ageGroup: p.age_group,
                      reportsCount: p.reports_count,
                      medianPriceNis: p.median_price_nis,
                      deltaNis: p.yoy_change_nis,
                      deltaPct: p.yoy_change_pct,
                    });
                  });
              }
            }
          } else {
            const pointByYear = new Map<number, (typeof baseAgePoints)[number]>();
            baseAgePoints.forEach((p) => pointByYear.set(p.school_year, p));
            const sortedAscPoints = baseAgePoints
              .slice()
              .sort((a, b) => a.school_year - b.school_year);
            const deltaByYear = new Map<
              number,
              { nis: number | null; pct: number | null }
            >();
            sortedAscPoints.forEach((pt, idx) => {
              if (idx === 0) {
                deltaByYear.set(pt.school_year, { nis: null, pct: null });
              } else {
                const prev = sortedAscPoints[idx - 1];
                const diffNis = pt.median_price_nis - prev.median_price_nis;
                const diffPct =
                  prev.median_price_nis > 0
                    ? Number(((diffNis / prev.median_price_nis) * 100).toFixed(1))
                    : null;
                deltaByYear.set(pt.school_year, { nis: diffNis, pct: diffPct });
              }
            });

            for (const yr of allTimelineYears) {
              if (activeYearsSet && !activeYearsSet.has(yr)) continue;
              const pt = pointByYear.get(yr);
              if (!pt) {
                renderRows.push({
                  kind: 'missing',
                  key: `missing-${yr}`,
                  schoolYear: yr,
                });
              } else {
                const d = deltaByYear.get(yr) || {
                  nis: pt.yoy_change_nis,
                  pct: pt.yoy_change_pct,
                };
                renderRows.push({
                  kind: 'data',
                  key: `${pt.school_year}-${pt.age_group}`,
                  schoolYear: pt.school_year,
                  ageGroup: pt.age_group,
                  reportsCount: pt.reports_count,
                  medianPriceNis: pt.median_price_nis,
                  deltaNis: d.nis,
                  deltaPct: d.pct,
                });
              }
            }
          }

          const showAgeTagInRow =
            effectiveAgeFilter === 'all' && historyAgeGroups.length > 1;

          const isHistoryFilterActive =
            historySelectedYears.length > 0 ||
            (historyAgeGroups.length > 1 && effectiveAgeFilter !== defaultAgeGroup);

          return (
            <section
              className="profile-block"
              aria-label="היסטוריית מחירים לאורך השנים"
            >
              <div className="yoy-header-row">
                <div className="yoy-title-with-sub">
                  <h3 className="block-title">📈 היסטוריית מחירים</h3>
                  {historyAgeGroups.length > 1 && effectiveAgeFilter !== 'all' && (
                    <span className="yoy-active-age-chip">
                      גילאי {formatCompactAgeRange([effectiveAgeFilter], effectiveAgeFilter)}
                    </span>
                  )}
                </div>

                {(historyAgeGroups.length > 1 || allTimelineYears.length >= 2) && (
                  <div className="yoy-year-filter-wrap">
                    <button
                      ref={historyYearBtnRef}
                      type="button"
                      className={`yoy-filter-icon-btn ${isHistoryFilterActive ? 'active' : ''}`}
                      aria-expanded={historyYearMenuOpen}
                      aria-label="סינון היסטוריית מחירים לפי גיל ושנים"
                      title="סינון גילאים ושנים"
                      onClick={() => setHistoryYearMenuOpen((v) => !v)}
                    >
                      <svg
                        width="15"
                        height="15"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                      </svg>
                    </button>

                    {historyYearMenuOpen && (
                      <div
                        ref={historyYearMenuRef}
                        className="yoy-year-popover"
                        role="menu"
                        aria-label="סינון היסטוריית מחירים לפי גיל ושנים"
                      >
                        {historyAgeGroups.length > 1 && (
                          <div className="report-col-pop-section">
                            <div className="report-col-pop-title">קבוצת גיל</div>
                            <div className="yoy-age-filter-pills">
                              {historyAgeGroups.map((ag) => (
                                <button
                                  key={ag}
                                  type="button"
                                  className={`yoy-age-pill ${effectiveAgeFilter === ag ? 'active' : ''}`}
                                  onClick={() => setHistoryAgeFilter(ag)}
                                >
                                  {formatCompactAgeRange([ag], ag)}
                                </button>
                              ))}
                              <button
                                type="button"
                                className={`yoy-age-pill ${effectiveAgeFilter === 'all' ? 'active' : ''}`}
                                onClick={() => setHistoryAgeFilter('all')}
                              >
                                הכול
                              </button>
                            </div>
                          </div>
                        )}

                        {allTimelineYears.length >= 2 && (
                          <div className="report-col-pop-section">
                            <div className="yoy-year-popover-head">
                              <span>שנים</span>
                              {historySelectedYears.length > 0 && (
                                <button
                                  type="button"
                                  className="dropdown-clear-link"
                                  onClick={() => setHistorySelectedYears([])}
                                >
                                  הכול
                                </button>
                              )}
                            </div>
                            {allTimelineYears.map((yr) => {
                              const checked = historySelectedYears.includes(yr);
                              return (
                                <label key={yr} className="yoy-year-check-row">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setHistorySelectedYears((prev) =>
                                        prev.includes(yr)
                                          ? prev.filter((y) => y !== yr)
                                          : [...prev, yr]
                                      );
                                    }}
                                  />
                                  <span>
                                    {formatHebrewYearShort(yr)}{' '}
                                    <small className="yoy-year-greg">
                                      ({yr - 1}/{String(yr).slice(-2)})
                                    </small>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="yoy-chart-rows">
                {renderRows.map((row) => {
                  if (row.kind === 'missing') {
                    return (
                      <div
                        key={row.key}
                        className={`yoy-bar-row yoy-bar-row-missing ${showAgeTagInRow ? 'with-age-tag' : ''}`}
                      >
                        <div
                          className="yoy-year-cell"
                          title={formatHebrewSchoolYear(row.schoolYear)}
                        >
                          <div className="yoy-year-stack">
                            <strong>{formatHebrewYearShort(row.schoolYear)}</strong>
                            <span>ללא דיווח</span>
                          </div>
                        </div>
                        <div className="yoy-bar-track missing-track">
                          <span className="yoy-missing-label">לא דווח מחיר</span>
                        </div>
                        <div className="yoy-change-col">
                          <span className="yoy-base-label">—</span>
                        </div>
                      </div>
                    );
                  }

                  const widthPct = Math.min(
                    100,
                    Math.max(
                      28,
                      Math.round((row.medianPriceNis / maxHistoryPrice) * 100)
                    )
                  );
                  const isNegative =
                    row.deltaNis !== null && row.deltaNis < 0;
                  const isPositive =
                    row.deltaNis !== null && row.deltaNis > 0;
                  const formattedDeltaNis =
                    row.deltaNis !== null
                      ? `${row.deltaNis > 0 ? '+' : row.deltaNis < 0 ? '-' : ''}₪${Math.abs(row.deltaNis).toLocaleString()}`
                      : '';
                  const formattedDeltaPct =
                    row.deltaPct !== null
                      ? `${row.deltaPct > 0 ? '+' : ''}${row.deltaPct}%`
                      : '';
                  const reportsLabel =
                    row.reportsCount === 1
                      ? 'דיווח 1'
                      : `${row.reportsCount} דיווחים`;

                  return (
                    <div
                      key={row.key}
                      className={`yoy-bar-row ${showAgeTagInRow ? 'with-age-tag' : ''}`}
                    >
                      <div
                        className="yoy-year-cell"
                        title={formatHebrewSchoolYear(row.schoolYear)}
                      >
                        <div className="yoy-year-stack">
                          <strong>{formatHebrewYearShort(row.schoolYear)}</strong>
                          <span>{reportsLabel}</span>
                        </div>
                        {showAgeTagInRow && (
                          <span className="yoy-age-mini-tag">
                            {formatCompactAgeRange([row.ageGroup], row.ageGroup)}
                          </span>
                        )}
                      </div>
                      <div className="yoy-bar-track">
                        <div
                          className="yoy-bar-fill"
                          style={{ width: `${widthPct}%` }}
                        >
                          ₪{row.medianPriceNis.toLocaleString()}
                        </div>
                      </div>
                      <div className="yoy-change-col">
                        {row.deltaPct !== null && row.deltaNis !== null ? (
                          <span
                            dir="ltr"
                            className={`yoy-delta-badge bidi-num ${
                              isNegative
                                ? 'delta-down'
                                : isPositive
                                  ? 'delta-up'
                                  : ''
                            }`}
                          >
                            {formattedDeltaNis} ({formattedDeltaPct})
                          </span>
                        ) : (
                          <span className="yoy-base-label">—</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })()}

        {/* 5. פירוט דיווחי הורים (אקורדיון + סינון ומיון מובנים בכותרות העמודות), שורת פעולות והבהרה */}
        <section className="profile-block" aria-label="פירוט דיווחים ופעולות">
          {individualReports.length > 0 && (
            <div className="reports-accordion-wrap">
              <button
                type="button"
                className="privacy-collapsible-btn"
                aria-expanded={showReportsTable}
                onClick={() => setShowReportsTable((v) => !v)}
              >
                <span>🧾 פירוט דיווחי הורים ({individualReports.length})</span>
                <span className="privacy-chevron" aria-hidden="true">
                  {showReportsTable ? '▴' : '▾'}
                </span>
              </button>

              {showReportsTable && (() => {
                const boolKey = (v: boolean | null): string =>
                  v === true ? 'yes' : v === false ? 'no' : 'unknown';
                const triKey = (v?: 'yes' | 'no' | 'unknown'): string =>
                  v === 'yes' ? 'yes' : v === 'no' ? 'no' : 'unknown';

                const parsedMinPrice =
                  reportPriceMin.trim() !== '' && Number.isFinite(Number(reportPriceMin))
                    ? Number(reportPriceMin)
                    : null;
                const parsedMaxPrice =
                  reportPriceMax.trim() !== '' && Number.isFinite(Number(reportPriceMax))
                    ? Number(reportPriceMax)
                    : null;
                const hasPriceRangeFilter =
                  parsedMinPrice !== null || parsedMaxPrice !== null;

                const activeColFiltersCount =
                  reportColFilters.year.length +
                  reportColFilters.age.length +
                  reportColFilters.friday.length +
                  reportColFilters.nutrition.length +
                  reportColFilters.shelter.length +
                  reportColFilters.cameras.length +
                  (hasPriceRangeFilter ? 1 : 0);

                const filteredReports = individualReports
                  .filter((r) => {
                    if (
                      reportColFilters.year.length > 0 &&
                      !reportColFilters.year.includes(String(r.school_year))
                    ) {
                      return false;
                    }
                    if (
                      reportColFilters.age.length > 0 &&
                      !reportColFilters.age.includes(r.age_group)
                    ) {
                      return false;
                    }
                    if (
                      parsedMinPrice !== null &&
                      r.monthly_price_nis < parsedMinPrice
                    ) {
                      return false;
                    }
                    if (
                      parsedMaxPrice !== null &&
                      r.monthly_price_nis > parsedMaxPrice
                    ) {
                      return false;
                    }
                    if (
                      reportColFilters.friday.length > 0 &&
                      !reportColFilters.friday.includes(boolKey(r.includes_friday))
                    ) {
                      return false;
                    }
                    if (
                      reportColFilters.nutrition.length > 0 &&
                      !reportColFilters.nutrition.includes(
                        boolKey(r.includes_nutrition)
                      )
                    ) {
                      return false;
                    }
                    if (
                      reportColFilters.shelter.length > 0 &&
                      !reportColFilters.shelter.includes(
                        triKey(r.reported_shelter_status)
                      )
                    ) {
                      return false;
                    }
                    if (
                      reportColFilters.cameras.length > 0 &&
                      !reportColFilters.cameras.includes(
                        triKey(r.reported_cameras_0_3)
                      )
                    ) {
                      return false;
                    }
                    return true;
                  })
                  .slice()
                  .sort((a, b) => {
                    const dir = reportSort.dir === 'asc' ? 1 : -1;
                    if (reportSort.col === 'price') {
                      return (a.monthly_price_nis - b.monthly_price_nis) * dir;
                    }
                    if (reportSort.col === 'age') {
                      return a.age_group.localeCompare(b.age_group) * dir;
                    }
                    return (a.school_year - b.school_year) * dir;
                  });

                const openColPopover = (
                  col: ReportColKey,
                  e: React.MouseEvent<HTMLButtonElement>
                ) => {
                  if (openReportColMenu?.col === col) {
                    setOpenReportColMenu(null);
                    openReportColBtnRef.current = null;
                    return;
                  }
                  openReportColBtnRef.current = e.currentTarget;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const popW = 204;
                  let left = rect.right - popW;
                  if (left < 10) left = 10;
                  if (left + popW > window.innerWidth - 10) {
                    left = Math.max(10, window.innerWidth - popW - 10);
                  }
                  const top = Math.min(
                    rect.bottom + 4,
                    Math.max(12, window.innerHeight - 250)
                  );
                  setOpenReportColMenu({ col, top, left });
                };

                const renderColHeaderBtn = (
                  col: ReportColKey,
                  label: string
                ) => {
                  const isSorted = reportSort.col === col;
                  const isFiltered =
                    col === 'price'
                      ? hasPriceRangeFilter
                      : reportColFilters[col].length > 0;
                  const isActive =
                    isFiltered ||
                    (isSorted && !(col === 'year' && reportSort.dir === 'desc'));
                  return (
                    <button
                      type="button"
                      className={`report-col-header-btn ${isActive ? 'active' : ''}`}
                      aria-label={`סינון ומיון לפי ${label}`}
                      aria-expanded={openReportColMenu?.col === col}
                      onClick={(e) => openColPopover(col, e)}
                    >
                      <span>{label}</span>
                      <span className="report-col-icon" aria-hidden="true">
                        {isFiltered ? (
                          <svg
                            width="11"
                            height="11"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            stroke="currentColor"
                            strokeWidth="2"
                          >
                            <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
                          </svg>
                        ) : isSorted ? (
                          reportSort.dir === 'asc' ? (
                            '↑'
                          ) : (
                            '↓'
                          )
                        ) : (
                          '▾'
                        )}
                      </span>
                    </button>
                  );
                };

                const getColOptions = (
                  col: Exclude<ReportColKey, 'price'>
                ): { value: string; label: string }[] => {
                  if (col === 'year') {
                    return Array.from(
                      new Set(individualReports.map((r) => r.school_year))
                    )
                      .sort((a, b) => b - a)
                      .map((yr) => ({
                        value: String(yr),
                        label: formatHebrewYearShort(yr),
                      }));
                  }
                  if (col === 'age') {
                    return Array.from(
                      new Set(individualReports.map((r) => r.age_group))
                    ).map((ag) => ({
                      value: ag,
                      label: formatCompactAgeRange([ag], ag),
                    }));
                  }
                  return [
                    { value: 'yes', label: '✓ כן' },
                    { value: 'no', label: '✗ לא' },
                    { value: 'unknown', label: '— לא צוין' },
                  ];
                };

                return (
                  <div
                    className="reports-breakdown-table-wrap"
                    onScroll={() => {
                      if (!openReportColBtnRef.current) return;
                      const rect =
                        openReportColBtnRef.current.getBoundingClientRect();
                      const popW = 204;
                      let left = rect.right - popW;
                      if (left < 10) left = 10;
                      if (left + popW > window.innerWidth - 10) {
                        left = Math.max(10, window.innerWidth - popW - 10);
                      }
                      const top = Math.min(
                        rect.bottom + 4,
                        Math.max(12, window.innerHeight - 250)
                      );
                      setOpenReportColMenu((prev) =>
                        prev ? { ...prev, top, left } : null
                      );
                    }}
                  >
                    {activeColFiltersCount > 0 && (
                      <div className="reports-active-filter-strip">
                        <span>
                          מציג {filteredReports.length} מתוך{' '}
                          {individualReports.length} דיווחים
                        </span>
                        <button
                          type="button"
                          className="dropdown-clear-link"
                          onClick={() => {
                            setReportColFilters({
                              year: [],
                              age: [],
                              friday: [],
                              nutrition: [],
                              shelter: [],
                              cameras: [],
                            });
                            setReportPriceMin('');
                            setReportPriceMax('');
                          }}
                        >
                          ✕ איפוס סינון טבלה
                        </button>
                      </div>
                    )}
                    <table className="reports-breakdown-table">
                      <thead>
                        <tr>
                          <th>{renderColHeaderBtn('year', 'שנה')}</th>
                          <th>{renderColHeaderBtn('age', 'גיל')}</th>
                          <th>{renderColHeaderBtn('price', 'מחיר')}</th>
                          <th>שעות א׳–ה׳</th>
                          <th>{renderColHeaderBtn('friday', 'שישי')}</th>
                          <th>{renderColHeaderBtn('nutrition', 'הזנה')}</th>
                          <th>{renderColHeaderBtn('shelter', 'ממ״ד')}</th>
                          {!isOnly3To6 && (
                            <th>{renderColHeaderBtn('cameras', 'מצלמות')}</th>
                          )}
                          <th>גודל</th>
                          <th>מקור</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredReports.length === 0 ? (
                          <tr>
                            <td
                              colSpan={isOnly3To6 ? 9 : 10}
                              className="reports-empty-filter-row"
                            >
                              אין דיווחים התואמים לסינון הנבחר.
                            </td>
                          </tr>
                        ) : (
                          filteredReports.map((rep, idx) => (
                        <tr key={idx}>
                          <td>{rep.school_year_label}</td>
                          <td>
                            <span
                              className="compact-age-pill"
                              title={rep.age_group_label_he}
                            >
                              {formatCompactAgeRange(
                                [rep.age_group],
                                rep.age_group_label_he
                              )}
                            </span>
                            {rep.is_municipal_tzaharon_only && (
                              <span className="tzaharon-mini-tag"> צהרון</span>
                            )}
                          </td>
                          <td>
                            <strong>
                              ₪{rep.monthly_price_nis.toLocaleString()}
                            </strong>
                          </td>
                          <td>
                            {rep.start_time_weekday && rep.end_time_weekday ? (
                              <span className="fact-value-ltr">
                                {rep.start_time_weekday}–{rep.end_time_weekday}
                              </span>
                            ) : (
                              <span
                                className="muted-dash"
                                title="לא צוין בגיליון המקור"
                              >
                                —
                              </span>
                            )}
                          </td>
                          <td>
                            {rep.includes_friday === null ? (
                              <span
                                className="muted-dash"
                                title="לא צוין בגיליון המקור"
                              >
                                —
                              </span>
                            ) : rep.includes_friday ? (
                              <span className="fact-value-ltr">
                                {rep.friday_start_time || '07:30'}–
                                {rep.friday_end_time || '12:30'}
                              </span>
                            ) : (
                              <span className="fact-no">✗</span>
                            )}
                          </td>
                          <td>
                            {rep.includes_nutrition === null ? (
                              <span
                                className="muted-dash"
                                title="לא צוין בגיליון המקור"
                              >
                                —
                              </span>
                            ) : rep.includes_nutrition ? (
                              <span className="fact-yes">✓</span>
                            ) : (
                              <span className="fact-no">✗</span>
                            )}
                          </td>
                          <td>
                            {rep.reported_shelter_status === 'yes' ? (
                              <span className="fact-yes">✓</span>
                            ) : rep.reported_shelter_status === 'no' ? (
                              <span className="fact-no">✗</span>
                            ) : (
                              <span className="muted-dash">—</span>
                            )}
                          </td>
                          {!isOnly3To6 && (
                            <td>
                              {rep.reported_cameras_0_3 === 'yes' ? (
                                <span className="fact-yes">✓</span>
                              ) : rep.reported_cameras_0_3 === 'no' ? (
                                <span className="fact-no">✗</span>
                              ) : (
                                <span className="muted-dash">—</span>
                              )}
                            </td>
                          )}
                          <td>
                            <span className="fact-value-ltr">
                              {formatSizeBucketShort(rep.reported_size_bucket)}
                            </span>
                          </td>
                          <td>
                            <span
                              className={`provenance-chip ${
                                rep.report_source === 'parent_verified_google'
                                  ? 'verified'
                                  : 'sheet-seed'
                              }`}
                            >
                              {rep.report_source_label_he}
                            </span>
                          </td>
                        </tr>
                          ))
                        )}
                      </tbody>
                    </table>

                    {openReportColMenu &&
                      createPortal(
                        <div
                          ref={reportColMenuRef}
                          className="report-col-popover"
                          role="menu"
                          aria-label="אפשרויות סינון ומיון לעמודה"
                          style={{
                            top: `${openReportColMenu.top}px`,
                            left: `${openReportColMenu.left}px`,
                          }}
                        >
                          <div className="report-col-popover-top">
                            <span className="report-col-pop-title">
                              {openReportColMenu.col === 'year'
                                ? 'שנה'
                                : openReportColMenu.col === 'age'
                                  ? 'גיל'
                                  : openReportColMenu.col === 'price'
                                    ? 'מחיר'
                                    : openReportColMenu.col === 'friday'
                                      ? 'שישי'
                                      : openReportColMenu.col === 'nutrition'
                                        ? 'הזנה'
                                        : openReportColMenu.col === 'shelter'
                                          ? 'ממ״ד'
                                          : 'מצלמות'}
                            </span>
                            <button
                              type="button"
                              className="report-col-pop-close"
                              aria-label="סגירת תפריט עמודה"
                              onClick={() => setOpenReportColMenu(null)}
                            >
                              ✕
                            </button>
                          </div>
                          {(openReportColMenu.col === 'year' ||
                            openReportColMenu.col === 'age' ||
                            openReportColMenu.col === 'price') && (
                            <div className="report-col-pop-section">
                              <div className="report-col-pop-title">מיון</div>
                              <button
                                type="button"
                                className={`report-col-pop-btn ${
                                  reportSort.col === openReportColMenu.col &&
                                  reportSort.dir === 'desc'
                                    ? 'active'
                                    : ''
                                }`}
                                onClick={() => {
                                  setReportSort({
                                    col: openReportColMenu.col as
                                      | 'year'
                                      | 'age'
                                      | 'price',
                                    dir: 'desc',
                                  });
                                  setOpenReportColMenu(null);
                                }}
                              >
                                {openReportColMenu.col === 'year'
                                  ? '↓ חדש לישן'
                                  : openReportColMenu.col === 'price'
                                    ? '↓ גבוה לנמוך'
                                    : '↓ יורד'}
                              </button>
                              <button
                                type="button"
                                className={`report-col-pop-btn ${
                                  reportSort.col === openReportColMenu.col &&
                                  reportSort.dir === 'asc'
                                    ? 'active'
                                    : ''
                                }`}
                                onClick={() => {
                                  setReportSort({
                                    col: openReportColMenu.col as
                                      | 'year'
                                      | 'age'
                                      | 'price',
                                    dir: 'asc',
                                  });
                                  setOpenReportColMenu(null);
                                }}
                              >
                                {openReportColMenu.col === 'year'
                                  ? '↑ ישן לחדש'
                                  : openReportColMenu.col === 'price'
                                    ? '↑ נמוך לגבוה'
                                    : '↑ עולה'}
                              </button>
                            </div>
                          )}

                          {openReportColMenu.col === 'price' && (
                            <div className="report-col-pop-section">
                              <div className="report-col-pop-head">
                                <span className="report-col-pop-title">
                                  טווח מחיר (₪)
                                </span>
                                {hasPriceRangeFilter && (
                                  <button
                                    type="button"
                                    className="dropdown-clear-link"
                                    onClick={() => {
                                      setReportPriceMin('');
                                      setReportPriceMax('');
                                    }}
                                  >
                                    ניקוי
                                  </button>
                                )}
                              </div>
                              <div className="report-price-range-inputs">
                                <input
                                  type="number"
                                  className="report-price-mini-input"
                                  aria-label="מחיר מינימום בטבלת הדיווחים"
                                  placeholder="מ-₪"
                                  min={0}
                                  max={50000}
                                  value={reportPriceMin}
                                  onChange={(e) =>
                                    setReportPriceMin(e.target.value)
                                  }
                                />
                                <span>—</span>
                                <input
                                  type="number"
                                  className="report-price-mini-input"
                                  aria-label="מחיר מקסימום בטבלת הדיווחים"
                                  placeholder="עד-₪"
                                  min={0}
                                  max={50000}
                                  value={reportPriceMax}
                                  onChange={(e) =>
                                    setReportPriceMax(e.target.value)
                                  }
                                />
                              </div>
                            </div>
                          )}

                          {openReportColMenu.col !== 'price' && (() => {
                            const filterCol = openReportColMenu.col as Exclude<
                              ReportColKey,
                              'price'
                            >;
                            const options = getColOptions(filterCol);
                            const selectedVals = reportColFilters[filterCol];
                            return (
                              <div className="report-col-pop-section">
                                <div className="report-col-pop-head">
                                  <span className="report-col-pop-title">
                                    סינון
                                  </span>
                                  {selectedVals.length > 0 && (
                                    <button
                                      type="button"
                                      className="dropdown-clear-link"
                                      onClick={() =>
                                        setReportColFilters((prev) => ({
                                          ...prev,
                                          [filterCol]: [],
                                        }))
                                      }
                                    >
                                      ניקוי
                                    </button>
                                  )}
                                </div>
                                {options.map((opt) => {
                                  const checked = selectedVals.includes(
                                    opt.value
                                  );
                                  return (
                                    <label
                                      key={opt.value}
                                      className="yoy-year-check-row"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() =>
                                          setReportColFilters((prev) => ({
                                            ...prev,
                                            [filterCol]: checked
                                              ? prev[filterCol].filter(
                                                  (v) => v !== opt.value
                                                )
                                              : [...prev[filterCol], opt.value],
                                          }))
                                        }
                                      />
                                      <span>{opt.label}</span>
                                    </label>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </div>,
                        document.body
                      )}
                  </div>
                );
              })()}
            </div>
          )}

          <details className="reliance-disclaimer-collapsible">
            <summary className="reliance-disclaimer-summary">
              <span>ℹ️ הבהרה משפטית ואחריות</span>
              <span className="disclaimer-chevron" aria-hidden="true">
                ▾
              </span>
            </summary>
            <footer className="reliance-disclaimer-box quiet-disclaimer">
              {daycare.reliance_disclaimer_he}
            </footer>
          </details>
        </section>
        </div>

        {/* פס פעולות קבוע בתחתית הכרטיס — זמין תמיד בלי גלילה בדסקטופ ובטלפון */}
        <div className="profile-sticky-footer">
          <div className="profile-actions-bar unified-row">
            <button
              type="button"
              className="profile-action-btn primary"
              onClick={() => onOpenReportModal(daycare, false)}
            >
              + דווחו / עדכנו מחיר
            </button>
            <div className="profile-secondary-actions">
              <button
                type="button"
                className="profile-action-btn outline"
                onClick={() => onOpenCorrectionModal(daycare)}
              >
                🚩 מצאתם טעות?
              </button>
              <button
                type="button"
                className="profile-action-btn secondary"
                onClick={() => onOpenReportModal(daycare, true)}
              >
                🗑️ ביטול דיווח
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
