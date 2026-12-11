import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DaycareDetailDto } from '../../services/api-client';
import {
  computeDistanceMeters,
  DaycareSortMode,
  formatDistanceAndWalkHe,
  GeoReferencePoint,
  sortDaycares,
} from '../../utils/discovery-helpers';
import { HeartIcon } from './HeartIcon';
import {
  formatHebrewYearShort,
  getActiveSchoolYear,
} from '../../utils/school-years';

interface DaycareListTableProps {
  items: DaycareDetailDto[];
  isLoading?: boolean;
  isPreSorted?: boolean;
  visibilityKey?: string;
  selectedId: string | null;
  hoveredId: string | null;
  cityMedianPriceNis: number | null;
  sortMode?: DaycareSortMode;
  onSortModeChange?: (mode: DaycareSortMode) => void;
  referencePoint?: GeoReferencePoint | null;
  savedIds?: string[];
  onToggleSaveId?: (id: string) => void;
  hasActiveFilters?: boolean;
  hasPriceOnlyFilter?: boolean;
  activeRadiusMeters?: number | null;
  onExpandRadius?: (nextMeters: number) => void;
  onDisablePriceOnlyFilter?: () => void;
  onResetAllFilters?: () => void;
  onPrefetchDaycare?: (id: string) => void;
  onSelectId: (id: string | null) => void;
  onHoverId: (id: string | null) => void;
  onOpenFullProfile: (daycare: DaycareDetailDto) => void;
  onReportForDaycare?: (daycare: DaycareDetailDto) => void;
  onFlagErrorForDaycare?: (daycare: DaycareDetailDto) => void;
  onExportExcel?: () => void;
}

const KNOWN_AGE_RANGES: Record<string, [number, number]> = {
  '0_1': [0, 1],
  '1_2': [1, 2],
  '2_3': [2, 3],
  '0_3': [0, 3],
  '0_3_mixed': [0, 3],
  '3_6': [3, 6],
};

/**
 * מאחד שכבות גיל לטווחים מספריים רציפים וקומפקטיים, למשל:
 * ['0_1', '1_2', '2_3'] -> '0–3', ['0_1', '1_2', '2_3', '3_6'] -> '0–6', ['1_2', '3_6'] -> '1–2, 3–6'
 */
export function formatCompactAgeRange(
  ageGroups: string[],
  fallbackLabel = ''
): string {
  const intervals: [number, number][] = [];

  for (const raw of ageGroups || []) {
    const code = raw.trim();
    if (KNOWN_AGE_RANGES[code]) {
      intervals.push([...KNOWN_AGE_RANGES[code]]);
      continue;
    }
    const match = code.match(/^(\d+)[_-](\d+)$/);
    if (match) {
      const start = Number(match[1]);
      const end = Number(match[2]);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        intervals.push([start, end]);
      }
    }
  }

  if (intervals.length === 0) {
    return fallbackLabel || '—';
  }

  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  const merged: [number, number][] = [intervals[0]];
  for (let i = 1; i < intervals.length; i += 1) {
    const prev = merged[merged.length - 1];
    const curr = intervals[i];
    if (curr[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], curr[1]);
    } else {
      merged.push(curr);
    }
  }

  return merged.map(([from, to]) => `${from}–${to}`).join(', ');
}

function formatCompactPriceCell(item: DaycareDetailDto): {
  primary: string;
  secondary: string | null;
  isMuted: boolean;
} {
  if (item.display_mode === 'no_price' || item.headline_price_nis === null) {
    return { primary: 'טרם דווח', secondary: null, isMuted: true };
  }

  if (
    item.display_mode === 'range' &&
    item.min_price_nis !== null &&
    item.max_price_nis !== null &&
    item.min_price_nis !== item.max_price_nis
  ) {
    return {
      primary: `₪${item.min_price_nis.toLocaleString()}–${item.max_price_nis.toLocaleString()}`,
      secondary: `⚠️ ${item.active_reports_count} דיווחים`,
      isMuted: false,
    };
  }

  const primary = `₪${item.headline_price_nis.toLocaleString()}`;
  let secondary: string | null = null;
  if (item.active_reports_count >= 2) {
    secondary = `✓ ${item.active_reports_count} דיווחים`;
  } else if (item.active_reports_count === 1) {
    secondary = 'דיווח בודד';
  }

  return { primary, secondary, isMuted: false };
}

/**
 * טבלת המסגרות הנגישה (ת"י 5568 AA) של "ילדי היקר"
 * מסונכרנת דו-כיוונית עם סיכות המפה (Hover & Click) ופותחת ישירות בלחיצה אחת את כרטיס הגן המלא.
 * (קוד הכרטיס הנפתח הקודם נשמר ב-LegacyInlineDaycareCard.tsx ללא עלות זמן ריצה.)
 */
export const DaycareListTable: React.FC<DaycareListTableProps> = ({
  items,
  isLoading = false,
  isPreSorted = false,
  visibilityKey,
  selectedId,
  hoveredId,
  cityMedianPriceNis,
  sortMode = 'name_asc',
  onSortModeChange,
  referencePoint = null,
  savedIds = [],
  onToggleSaveId,
  hasActiveFilters = false,
  hasPriceOnlyFilter = false,
  activeRadiusMeters = null,
  onExpandRadius,
  onDisablePriceOnlyFilter,
  onResetAllFilters,
  onPrefetchDaycare,
  onSelectId,
  onHoverId,
  onOpenFullProfile,
}) => {
  const tableContainerRef = useRef<HTMLDivElement | null>(null);
  const prefetchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pageSize, setPageSize] = useState<10 | 20 | 50 | 100>(50);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [internalSortMode, setInternalSortMode] =
    useState<DaycareSortMode>(sortMode);

  useEffect(() => {
    setInternalSortMode(sortMode);
  }, [sortMode]);

  const effectiveSortMode = onSortModeChange ? sortMode : internalSortMode;
  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);

  const sortedItems = useMemo(
    () =>
      sortDaycares(
        items,
        effectiveSortMode,
        referencePoint,
        isPreSorted && effectiveSortMode === 'name_asc'
      ),
    [items, effectiveSortMode, referencePoint, isPreSorted]
  );

  const MOBILE_BATCH_SIZE = 50;
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const [mobileVisibleCount, setMobileVisibleCount] =
    useState<number>(MOBILE_BATCH_SIZE);

  useEffect(() => {
    const handleResize = () => {
      setIsMobileViewport(window.innerWidth < 768);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // איפוס כמות הגנים בטעינה הדרגתית במובייל כשהרשימה המסוננת משתנה
  useEffect(() => {
    setMobileVisibleCount(MOBILE_BATCH_SIZE);
  }, [items]);

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * pageSize;
  const visibleItems = isMobileViewport
    ? sortedItems.slice(0, mobileVisibleCount)
    : sortedItems.slice(startIndex, startIndex + pageSize);

  const handleTableScroll = () => {
    if (!isMobileViewport || !tableContainerRef.current) return;
    const el = tableContainerRef.current;
    if (
      mobileVisibleCount < sortedItems.length &&
      el.scrollHeight - el.scrollTop - el.clientHeight < 220
    ) {
      setMobileVisibleCount((prev) =>
        Math.min(sortedItems.length, prev + MOBILE_BATCH_SIZE)
      );
    }
  };

  // איפוס לעמוד 1 כאשר אורך הרשימה המסוננת קטן מהעמוד הנוכחי
  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(1);
    }
  }, [currentPage, totalPages]);

  // סנכרון דו-כיווני מפה -> רשימה: כשבוחרים גן מהמפה (או עוברים במובייל ממפה לרשימה/משולב), קופצים לעמוד/מקטע שלו וגוללים אליו
  useEffect(() => {
    if (!selectedId) return;
    if (isMobileViewport && visibilityKey === 'map') return;
    const idx = sortedItems.findIndex((item) => item.id === selectedId);
    if (idx < 0) return;

    if (isMobileViewport) {
      if (idx >= mobileVisibleCount) {
        setMobileVisibleCount(
          Math.min(sortedItems.length, Math.max(idx + 10, MOBILE_BATCH_SIZE))
        );
      }
    } else {
      const targetPage = Math.floor(idx / pageSize) + 1;
      if (targetPage !== currentPage) {
        setCurrentPage(targetPage);
      }
    }

    const rafId = window.requestAnimationFrame(() => {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(selectedId)
          : selectedId;
      const row = tableContainerRef.current?.querySelector(
        `tr[data-daycare-id="${escaped}"]`
      );
      if (row && typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    selectedId,
    sortedItems,
    isMobileViewport,
    visibilityKey,
    pageSize,
    currentPage,
    mobileVisibleCount,
  ]);

  // קפיצה אוטומטית לעמוד / טווח של הגן שנבחר על המפה + גלילה אליו
  useEffect(() => {
    if (!selectedId) return;
    const idx = sortedItems.findIndex((it) => it.id === selectedId);
    if (idx >= 0) {
      if (isMobileViewport) {
        if (idx >= mobileVisibleCount) {
          setMobileVisibleCount(
            Math.min(
              sortedItems.length,
              Math.ceil((idx + 1) / MOBILE_BATCH_SIZE) * MOBILE_BATCH_SIZE
            )
          );
        }
      } else {
        const targetPage = Math.floor(idx / pageSize) + 1;
        if (targetPage !== safePage) {
          setCurrentPage(targetPage);
        }
      }
    }
  }, [selectedId, sortedItems, pageSize, safePage, isMobileViewport, mobileVisibleCount]);

  // גלילה אוטומטית חלקה אל השורה הנבחרת בטבלה (למשל בעת לחיצה על סיכה במפה)
  useEffect(() => {
    if (!selectedId || !tableContainerRef.current) return;
    const row = tableContainerRef.current.querySelector(
      `tr[data-daycare-id="${selectedId}"]`
    );
    if (row && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [selectedId, safePage]);

  const applyColumnSort = (next: DaycareSortMode) => {
    setInternalSortMode(next);
    onSortModeChange?.(next);
    setCurrentPage(1);
  };

  const renderSortArrow = (ascMode: DaycareSortMode, descMode: DaycareSortMode) => {
    if (effectiveSortMode === ascMode) {
      return (
        <span className="th-sort-arrow active" aria-hidden="true">
          ↑
        </span>
      );
    }
    if (effectiveSortMode === descMode) {
      return (
        <span className="th-sort-arrow active" aria-hidden="true">
          ↓
        </span>
      );
    }
    return (
      <span className="th-sort-arrow" aria-hidden="true">
        ↕
      </span>
    );
  };

  return (
    <div className="app-item-list-container">
      {cityMedianPriceNis !== null && (
        <div className="area-summary-bar">
          <div className="area-summary-left">
            <span className="summary-total-badge" title="מספר המסגרות המוצגות">
              {items.length.toLocaleString()}
            </span>
            <span>
              חציון מחיר באזור:{' '}
              <strong>₪{cityMedianPriceNis.toLocaleString()}</strong>
            </span>
          </div>
        </div>
      )}

      <div
        className="app-table-scroll"
        ref={tableContainerRef}
        onScroll={handleTableScroll}
        onTouchStart={() => {
          if (document.activeElement instanceof HTMLInputElement) {
            document.activeElement.blur();
          }
        }}
      >
        <table className="app-table" aria-label="רשימת מעונות וגני ילדים">
          <thead>
            <tr>
              <th
                scope="col"
                aria-sort={
                  effectiveSortMode === 'name_asc' ||
                  effectiveSortMode === 'distance_asc'
                    ? 'ascending'
                    : effectiveSortMode === 'name_desc' ||
                        effectiveSortMode === 'distance_desc'
                      ? 'descending'
                      : 'none'
                }
              >
                <div className="th-name-dist-group">
                  <button
                    type="button"
                    className={`th-sort-btn ${
                      effectiveSortMode === 'name_asc' ||
                      effectiveSortMode === 'name_desc'
                        ? 'active'
                        : ''
                    }`}
                    aria-label="מיון לפי שם המסגרת"
                    onClick={() =>
                      applyColumnSort(
                        effectiveSortMode === 'name_asc' ? 'name_desc' : 'name_asc'
                      )
                    }
                  >
                    <span>שם וכתובת</span>
                    {renderSortArrow('name_asc', 'name_desc')}
                  </button>
                  {referencePoint && (
                    <button
                      type="button"
                      className={`th-sort-btn th-dist-sub-btn ${
                        effectiveSortMode === 'distance_asc' ||
                        effectiveSortMode === 'distance_desc'
                          ? 'active'
                          : ''
                      }`}
                      aria-label="מיון לפי מרחק"
                      onClick={() =>
                        applyColumnSort(
                          effectiveSortMode === 'distance_asc'
                            ? 'distance_desc'
                            : 'distance_asc'
                        )
                      }
                    >
                      <span>מרחק</span>
                      {renderSortArrow('distance_asc', 'distance_desc')}
                    </button>
                  )}
                </div>
              </th>
              <th
                scope="col"
                aria-sort={
                  effectiveSortMode === 'age_asc'
                    ? 'ascending'
                    : effectiveSortMode === 'age_desc'
                      ? 'descending'
                      : 'none'
                }
              >
                <button
                  type="button"
                  className={`th-sort-btn th-center ${
                    effectiveSortMode === 'age_asc' ||
                    effectiveSortMode === 'age_desc'
                      ? 'active'
                      : ''
                  }`}
                  aria-label="מיון לפי קבוצת גיל"
                  onClick={() =>
                    applyColumnSort(
                      effectiveSortMode === 'age_asc' ? 'age_desc' : 'age_asc'
                    )
                  }
                >
                  <span>גיל</span>
                  {renderSortArrow('age_asc', 'age_desc')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={
                  effectiveSortMode === 'price_asc'
                    ? 'ascending'
                    : effectiveSortMode === 'price_desc'
                      ? 'descending'
                      : 'none'
                }
              >
                <button
                  type="button"
                  className={`th-sort-btn th-center ${
                    effectiveSortMode === 'price_asc' ||
                    effectiveSortMode === 'price_desc'
                      ? 'active'
                      : ''
                  }`}
                  aria-label="מיון לפי מחיר חודשי"
                  onClick={() =>
                    applyColumnSort(
                      effectiveSortMode === 'price_asc' ? 'price_desc' : 'price_asc'
                    )
                  }
                >
                  <span className="header-price-line">
                    מחיר{' '}
                    <span className="header-year-sub">
                      ({formatHebrewYearShort(getActiveSchoolYear())})
                    </span>
                  </span>
                  {renderSortArrow('price_asc', 'price_desc')}
                </button>
              </th>
              <th
                scope="col"
                aria-sort={
                  effectiveSortMode === 'license_asc'
                    ? 'ascending'
                    : effectiveSortMode === 'license_desc'
                      ? 'descending'
                      : 'none'
                }
              >
                <button
                  type="button"
                  className={`th-sort-btn th-center ${
                    effectiveSortMode === 'license_asc' ||
                    effectiveSortMode === 'license_desc'
                      ? 'active'
                      : ''
                  }`}
                  aria-label="מיון לפי סטטוס רישוי"
                  onClick={() =>
                    applyColumnSort(
                      effectiveSortMode === 'license_asc'
                        ? 'license_desc'
                        : 'license_asc'
                    )
                  }
                >
                  <span>רישוי</span>
                  {renderSortArrow('license_asc', 'license_desc')}
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            {isLoading && items.length === 0 ? (
              <>
                <tr className="list-loading-banner-row">
                  <td colSpan={4}>
                    <div
                      className="list-loading-banner"
                      role="status"
                      aria-live="polite"
                    >
                      <span className="list-loading-spinner" aria-hidden="true" />
                      <span>טוען את מאגר המסגרות...</span>
                    </div>
                  </td>
                </tr>
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <tr
                    key={`skeleton-${idx}`}
                    className="skeleton-row"
                    aria-hidden="true"
                  >
                    <td>
                      <div className="skeleton-bar skeleton-title" />
                      <div className="skeleton-bar skeleton-sub" />
                    </td>
                    <td>
                      <div className="skeleton-bar skeleton-pill" />
                    </td>
                    <td>
                      <div className="skeleton-bar skeleton-price" />
                    </td>
                    <td>
                      <div className="skeleton-bar skeleton-icon" />
                    </td>
                  </tr>
                ))}
              </>
            ) : visibleItems.length === 0 ? (
              <tr className="list-empty-row">
                <td colSpan={4}>
                  <div className="zero-results-recovery">
                    <p className="zero-results-title">
                      לא נמצאו מסגרות תואמות לסינון הנוכחי.
                    </p>
                    {(activeRadiusMeters ||
                      hasPriceOnlyFilter ||
                      hasActiveFilters) && (
                      <div className="zero-results-actions">
                        {activeRadiusMeters &&
                          activeRadiusMeters < 5000 &&
                          onExpandRadius && (
                            <button
                              type="button"
                              className="zero-recovery-btn primary"
                              onClick={() =>
                                onExpandRadius(
                                  activeRadiusMeters < 1000
                                    ? 1000
                                    : activeRadiusMeters < 2000
                                      ? 2000
                                      : 5000
                                )
                              }
                            >
                              {`הרחבת רדיוס ל-${
                                activeRadiusMeters < 1000
                                  ? '1 ק״מ'
                                  : activeRadiusMeters < 2000
                                    ? '2 ק״מ'
                                    : '5 ק״מ'
                              }`}
                            </button>
                          )}
                        {hasPriceOnlyFilter && onDisablePriceOnlyFilter && (
                          <button
                            type="button"
                            className="zero-recovery-btn primary"
                            onClick={onDisablePriceOnlyFilter}
                          >
                            הצג גם גנים ללא דיווח מחיר
                          </button>
                        )}
                        {hasActiveFilters && onResetAllFilters && (
                          <button
                            type="button"
                            className="zero-recovery-btn"
                            onClick={onResetAllFilters}
                          >
                            איפוס כל הסינונים
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              visibleItems.map((item) => {
              const isSelected = selectedId === item.id;
              const isHovered = hoveredId === item.id;
              const isSaved = savedSet.has(item.id);
              const compactAge = formatCompactAgeRange(
                item.target_age_groups,
                item.age_group_label_he
              );
              const priceCell = formatCompactPriceCell(item);
              const distanceBadge = referencePoint
                ? formatDistanceAndWalkHe(
                    computeDistanceMeters(
                      referencePoint.lat,
                      referencePoint.lon,
                      item.lat,
                      item.lon
                    )
                  )
                : null;
              const relativeDiffPct =
                !item.is_subsidized &&
                item.headline_price_nis !== null &&
                cityMedianPriceNis !== null &&
                cityMedianPriceNis > 0
                  ? Math.round(
                      ((item.headline_price_nis - cityMedianPriceNis) /
                        cityMedianPriceNis) *
                        100
                    )
                  : null;

              return (
                <tr
                  key={item.id}
                  data-daycare-id={item.id}
                  className={`item-row ${isSelected ? 'active' : ''} ${
                    isHovered ? 'hovered' : ''
                  }`}
                  onMouseEnter={() => {
                    onHoverId(item.id);
                    if (onPrefetchDaycare) {
                      if (prefetchTimerRef.current) {
                        clearTimeout(prefetchTimerRef.current);
                      }
                      prefetchTimerRef.current = setTimeout(() => {
                        onPrefetchDaycare(item.id);
                      }, 120);
                    }
                  }}
                  onMouseLeave={() => {
                    onHoverId(null);
                    if (prefetchTimerRef.current) {
                      clearTimeout(prefetchTimerRef.current);
                      prefetchTimerRef.current = null;
                    }
                  }}
                  onTouchStart={() => onPrefetchDaycare?.(item.id)}
                  onClick={() => {
                    onSelectId(item.id);
                    onOpenFullProfile(item);
                  }}
                >
                  <td>
                    <div className="table-daycare-cell-layout">
                      {onToggleSaveId && (
                        <button
                          type="button"
                          className={`row-save-heart-btn ${isSaved ? 'saved' : ''}`}
                          aria-label={
                            isSaved
                              ? `הסרה מהמועדפים: ${item.name}`
                              : `שמירה במועדפים: ${item.name}`
                          }
                          aria-pressed={isSaved}
                          title={isSaved ? 'הסרה מהמועדפים' : 'שמירה במועדפים'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSaveId(item.id);
                          }}
                        >
                          <HeartIcon filled={isSaved} size={15} />
                        </button>
                      )}
                      <div className="table-daycare-text-col">
                        <div className="table-name-row">
                          <strong>{item.name}</strong>
                          {item.is_subsidized && (
                            <span
                              className="subsidized-inline-tag"
                              title="מסגרת מסובסדת (סמל / רשות)"
                            >
                              מסובסד
                            </span>
                          )}
                          {item.has_official_sanction && (
                            <span
                              className="sanction-inline-tag"
                              title={
                                item.official_sanction_text ||
                                'קיים עיצום כספי רשמי במרשם משרד החינוך'
                              }
                            >
                              ⚠️ עיצום כספי
                            </span>
                          )}
                        </div>
                        <div className="table-sub-address">{item.address}</div>
                        {distanceBadge && (
                          <div className="table-distance-row">
                            <span className="table-distance-chip">
                              📍 {distanceBadge}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>
                    <span
                      className="compact-age-pill"
                      title={item.age_group_label_he}
                    >
                      {compactAge}
                    </span>
                  </td>
                  <td>
                    <div
                      className={`compact-price-main ${priceCell.isMuted ? 'muted' : ''}`}
                    >
                      {priceCell.primary}
                    </div>
                    {priceCell.secondary && (
                      <div className="compact-price-sub">
                        {priceCell.secondary}
                      </div>
                    )}
                    {relativeDiffPct !== null &&
                      Math.abs(relativeDiffPct) >= 5 && (
                        <div
                          className={`compact-price-rel-tag ${
                            relativeDiffPct < 0 ? 'cheaper' : 'pricier'
                          }`}
                        >
                          {relativeDiffPct < 0
                            ? `↓ ${Math.abs(relativeDiffPct)}% מתחת לחציון`
                            : `↑ +${relativeDiffPct}% מעל החציון`}
                        </div>
                      )}
                  </td>
                  <td>
                    <span
                      className={`licensing-icon ${item.license_icon_code}`}
                      title={item.license_status_label_he}
                      aria-label={item.license_status_label_he}
                    />
                  </td>
                </tr>
              );
            })
            )}
          </tbody>
        </table>
      </div>

      {!isMobileViewport && items.length > 10 && (
        <div
          className="table-pagination-bar"
          role="navigation"
          aria-label="דפדוף ברשימת המסגרות"
        >
          <div className="pagination-range-info">
            {`מציג ${(startIndex + 1).toLocaleString()}–${Math.min(startIndex + pageSize, items.length).toLocaleString()} מתוך ${items.length.toLocaleString()}`}
          </div>

          <div className="pagination-controls">
            <label className="pagination-size-label">
              <span>בדף:</span>
              <select
                aria-label="מספר מסגרות בדף"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value) as 10 | 20 | 50 | 100);
                  setCurrentPage(1);
                }}
              >
                <option value={10}>10</option>
                <option value={20}>20</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </label>

            <button
              type="button"
              className="pagination-btn"
              disabled={safePage <= 1}
              onClick={() => {
                setCurrentPage((p) => Math.max(1, p - 1));
                if (tableContainerRef.current) {
                  tableContainerRef.current.scrollTop = 0;
                }
              }}
            >
              הקודם
            </button>
            <span className="pagination-page-indicator">
              עמוד {safePage.toLocaleString()} / {totalPages.toLocaleString()}
            </span>
            <button
              type="button"
              className="pagination-btn"
              disabled={safePage >= totalPages}
              onClick={() => {
                setCurrentPage((p) => Math.min(totalPages, p + 1));
                if (tableContainerRef.current) {
                  tableContainerRef.current.scrollTop = 0;
                }
              }}
            >
              הבא
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
