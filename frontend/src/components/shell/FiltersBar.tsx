import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AutocompleteLocationDto,
  fetchAutocompleteLocations,
} from '../../services/api-client';
import {
  clearRecentSearches,
  computePriceHistogramBins,
  DaycareSortMode,
  loadRecentSearches,
  pushRecentSearch,
} from '../../utils/discovery-helpers';
import { MapColorMode } from './AppHeader';
import { HeartIcon } from './HeartIcon';
import { useModalDismiss } from './useModalDismiss';

export type FilterDialogKey =
  | 'age_group'
  | 'licensing'
  | 'subsidy'
  | 'price'
  | 'features'
  | 'radius'
  | 'color_mode'
  | 'saved_menu'
  | 'mobile_sort'
  | null;

export interface ActiveFilters {
  searchTerm: string;
  ageGroups: string[];
  licensing: string[];
  subsidy: string[];
  features: string[];
  priceMin?: number | null;
  priceMax?: number | null;
  hasPriceOnly?: boolean;
}

export const PRICE_SLIDER_MIN = 0;
export const PRICE_SLIDER_MAX = 10000;
export const PRICE_SLIDER_STEP = 100;

export function formatRadiusCompact(meters: number): string {
  if (meters >= 1000) {
    const km = meters / 1000;
    const formatted = Number.isInteger(km)
      ? String(km)
      : km.toFixed(1).replace(/\.0$/, '');
    return `${formatted} ק״מ`;
  }
  return `${Math.round(meters)} מ׳`;
}

export interface AddressFilterSummary {
  label: string;
  radiusMeters: number;
  nearbyCount: number;
}

interface FiltersBarProps {
  filters: ActiveFilters;
  colorMode?: MapColorMode;
  onColorModeChange?: (mode: MapColorMode) => void;
  onFiltersChange: (next: ActiveFilters) => void;
  onSelectAutocompleteSuggestion?: (suggestion: AutocompleteLocationDto) => void;
  onSearchFreeAddress?: (addressQuery: string) => void;
  addressFilter?: AddressFilterSummary | null;
  activeTargetLabel?: string | null;
  onClearActiveTarget?: () => void;
  onAddressRadiusChange?: (meters: number) => void;
  onClearAddressFilter?: () => void;
  resultsCount?: number;
  sortMode?: DaycareSortMode;
  onSortModeChange?: (mode: DaycareSortMode) => void;
  savedCount?: number;
  savedOnly?: boolean;
  onToggleSavedOnly?: () => void;
  onOpenCompare?: () => void;
  onClearAllSaved?: () => void;
  onRequestUserLocation?: () => void;
  isLocatingUser?: boolean;
  priceSamplesNis?: number[];
  externalModalRequest?: { focus: 'search' | 'filters'; nonce: number } | null;
  hideTopBar?: boolean;
  onApplyResults?: () => void;
  onRecentSearchesChange?: () => void;
}

const AGE_GROUP_0_3_SUB_OPTIONS: { value: string; shortLabel: string; hint: string }[] = [
  { value: '0_3', shortLabel: '0–3', hint: 'רב-גילי' },
  { value: '0_1', shortLabel: '0–1', hint: 'תינוקות' },
  { value: '1_2', shortLabel: '1–2', hint: 'פעוטות' },
  { value: '2_3', shortLabel: '2–3', hint: 'בוגרים' },
];

const AGE_GROUP_3_6_OPTION = {
  value: '3_6',
  shortLabel: '3–6',
  hint: 'גן ילדים',
};

const SUBSIDY_PILL_OPTIONS: { value: string; icon: string; label: string }[] = [
  { value: 'yes', icon: '🏛️', label: 'מעון סמל מסובסד' },
  { value: 'no', icon: '🏠', label: 'מסגרת פרטית' },
  { value: 'tzaharon', icon: '🎒', label: 'גן עירייה / צהרון' },
];

const LICENSING_PILL_OPTIONS: { value: string; icon: string; label: string }[] = [
  { value: 'valid', icon: '✅', label: 'רישיון בתוקף' },
  { value: 'in_progress', icon: '⏳', label: 'בתהליך רישוי' },
  { value: 'symbol_recognized', icon: '🔖', label: 'סמל מוכר' },
  { value: 'municipal_verified', icon: '🗺️', label: 'מאגר עירוני' },
  { value: 'stop_order_active', icon: '⛔', label: 'צו הפסקה פעיל' },
];

const FEATURES_PILL_OPTIONS: { value: string; icon: string; label: string }[] = [
  { value: 'has_shelter', icon: '🛡️', label: 'ממ״ד / מקלט' },
  { value: 'has_cameras', icon: '📹', label: 'מצלמות (0–3)' },
  { value: 'includes_nutrition', icon: '🍽️', label: 'כולל הזנה' },
  { value: 'includes_friday', icon: '📅', label: 'פעיל בשישי' },
  { value: 'no_sanctions', icon: '✔️', label: 'ללא עיצומים/צווים' },
  { value: 'has_phone', icon: '📞', label: 'כולל טלפון' },
];

const PRICE_QUICK_PRESETS: {
  label: string;
  min: number | null;
  max: number | null;
}[] = [
  { label: 'עד ₪3,000', min: null, max: 3000 },
  { label: '₪3,000–4,500', min: 3000, max: 4500 },
  { label: '₪4,500–6,000', min: 4500, max: 6000 },
  { label: '₪6,000+', min: 6000, max: null },
];

export function kindBadgeLabel(item: AutocompleteLocationDto): string {
  if (item.matched_by === 'symbol') return 'סמל מוסד';
  if (item.kind === 'city') return 'עיר / יישוב';
  if (item.kind === 'neighborhood') return 'שכונה';
  if (item.kind === 'street') return 'רחוב';
  if (item.kind === 'address') return 'כתובת';
  if (item.kind === 'daycare') return 'מוסד';
  return 'חיפוש';
}

/**
 * שורת חיפוש וסינון מאוחדת בשורה אחת נקייה (במובייל ובלפטופ) + חלונית "חיפוש וסינון" מלאה.
 */
export const FiltersBar: React.FC<FiltersBarProps> = ({
  filters,
  onFiltersChange,
  onSelectAutocompleteSuggestion,
  onSearchFreeAddress,
  addressFilter,
  activeTargetLabel,
  onClearActiveTarget,
  onClearAddressFilter,
  resultsCount,
  savedCount = 0,
  savedOnly = false,
  onToggleSavedOnly,
  onOpenCompare,
  onClearAllSaved,
  onRequestUserLocation,
  isLocatingUser = false,
  priceSamplesNis = [],
  externalModalRequest = null,
  hideTopBar = false,
  onApplyResults,
  onRecentSearchesChange,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [modalEntryFocus, setModalEntryFocus] = useState<'search' | 'filters'>(
    'search'
  );
  const [savedMenuOpen, setSavedMenuOpen] = useState(false);

  const [queryDraft, setQueryDraft] = useState('');
  const [suggestions, setSuggestions] = useState<AutocompleteLocationDto[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const [recentSearches, setRecentSearches] = useState<AutocompleteLocationDto[]>(() =>
    loadRecentSearches()
  );

  const [priceMinText, setPriceMinText] = useState<string>(
    filters.priceMin != null ? String(filters.priceMin) : ''
  );
  const [priceMaxText, setPriceMaxText] = useState<string>(
    filters.priceMax != null ? String(filters.priceMax) : ''
  );

  const modalSearchInputRef = useRef<HTMLInputElement | null>(null);
  const modalScrollBodyRef = useRef<HTMLDivElement | null>(null);
  const filtersSectionRef = useRef<HTMLDivElement | null>(null);
  const suggestionsListRef = useRef<HTMLDivElement | null>(null);
  const savedWrapRef = useRef<HTMLDivElement | null>(null);

  useModalDismiss(modalOpen, () => setModalOpen(false));
  useModalDismiss(savedMenuOpen, () => setSavedMenuOpen(false));

  useEffect(() => {
    setPriceMinText(filters.priceMin != null ? String(filters.priceMin) : '');
  }, [filters.priceMin]);

  useEffect(() => {
    setPriceMaxText(filters.priceMax != null ? String(filters.priceMax) : '');
  }, [filters.priceMax]);

  // סגירת תפריט השמורים בלחיצה מחוץ לו
  useEffect(() => {
    if (!savedMenuOpen) return;
    const onDocMouseDown = (ev: MouseEvent) => {
      if (
        savedWrapRef.current &&
        !savedWrapRef.current.contains(ev.target as Node)
      ) {
        setSavedMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    return () => document.removeEventListener('mousedown', onDocMouseDown);
  }, [savedMenuOpen]);

  // פתיחת חלונית החיפוש/סינון גם מבחוץ (למשל מדף הבית הנקי)
  useEffect(() => {
    if (!externalModalRequest) return;
    setQueryDraft('');
    setRecentSearches(loadRecentSearches());
    setSearchFocused(externalModalRequest.focus === 'search');
    setModalEntryFocus(externalModalRequest.focus);
    setModalOpen(true);
  }, [externalModalRequest]);

  // פתיחת חלונית החיפוש והסינון: פוקוס אוטומטי על תיבת החיפוש או גלילה מהירה ונראית לעין בדיוק לכותרת הפילטר הראשון
  useEffect(() => {
    if (!modalOpen) return;
    setRecentSearches(loadRecentSearches());
    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    let animRaf = 0;

    const initialRaf = requestAnimationFrame(() => {
      const scrollEl = modalScrollBodyRef.current;
      if (scrollEl) {
        scrollEl.scrollTop = 0;
      }
      if (modalEntryFocus === 'search') {
        modalSearchInputRef.current?.focus();
        return;
      }

      delayTimer = setTimeout(() => {
        const container = modalScrollBodyRef.current;
        const targetEl = filtersSectionRef.current;
        if (!container || !targetEl) return;
        const containerRect = container.getBoundingClientRect();
        const targetRect = targetEl.getBoundingClientRect();
        const measuredTop =
          targetRect.top - containerRect.top + container.scrollTop - 4;
        const targetTop = Math.max(
          0,
          Number.isFinite(measuredTop) && measuredTop > 0
            ? measuredTop
            : Math.max(0, targetEl.offsetTop - 8)
        );
        if (targetTop <= 0) {
          if (typeof targetEl.scrollIntoView === 'function') {
            targetEl.scrollIntoView({ block: 'start', behavior: 'smooth' });
          }
          return;
        }
        const startTop = container.scrollTop;
        const durationMs = 260;
        const startTime =
          typeof performance !== 'undefined' ? performance.now() : Date.now();
        const step = (now: number) => {
          const elapsed = Math.max(0, now - startTime);
          const progress = Math.min(1, elapsed / durationMs);
          const eased = 1 - Math.pow(1 - progress, 3);
          container.scrollTop = startTop + (targetTop - startTop) * eased;
          if (progress < 1) {
            animRaf = requestAnimationFrame(step);
          }
        };
        animRaf = requestAnimationFrame(step);
      }, 75);
    });

    return () => {
      cancelAnimationFrame(initialRaf);
      if (delayTimer) clearTimeout(delayTimer);
      if (animRaf) cancelAnimationFrame(animRaf);
    };
  }, [modalOpen, modalEntryFocus]);

  // השלמה אוטומטית חיה מ-API בזמן הקלדה בתוך החלונית
  useEffect(() => {
    if (!modalOpen) return;
    const trimmed = queryDraft.trim();
    if (trimmed.length < 2) {
      setSuggestions([]);
      setLoadingSuggestions(false);
      return;
    }
    let cancelled = false;
    setLoadingSuggestions(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetchAutocompleteLocations(trimmed);
        if (!cancelled) {
          setSuggestions(res);
          setHighlightedIdx(-1);
        }
      } finally {
        if (!cancelled) {
          setLoadingSuggestions(false);
        }
      }
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queryDraft, modalOpen]);

  const activeFiltersCount = useMemo(() => {
    let count =
      filters.ageGroups.length +
      filters.licensing.length +
      filters.subsidy.length +
      filters.features.length;
    if (filters.priceMin != null || filters.priceMax != null) count += 1;
    if (filters.hasPriceOnly) count += 1;
    return count;
  }, [filters]);

  const displayedTargetText =
    activeTargetLabel?.trim() ||
    addressFilter?.label?.trim() ||
    filters.searchTerm.trim() ||
    '';

  const hasAnyResettableState =
    activeFiltersCount > 0 || Boolean(displayedTargetText) || savedOnly;

  const histogramBins = useMemo(
    () =>
      computePriceHistogramBins(
        priceSamplesNis,
        16,
        PRICE_SLIDER_MIN,
        PRICE_SLIDER_MAX
      ),
    [priceSamplesNis]
  );

  const openModalForSearch = () => {
    setQueryDraft('');
    setRecentSearches(loadRecentSearches());
    setSearchFocused(true);
    setModalEntryFocus('search');
    setModalOpen(true);
  };

  const openModalForFilters = (e: React.MouseEvent) => {
    e.stopPropagation();
    setQueryDraft('');
    setRecentSearches(loadRecentSearches());
    setSearchFocused(false);
    setModalEntryFocus('filters');
    setModalOpen(true);
  };

  const handleClearCurrentTarget = (e: React.MouseEvent) => {
    e.stopPropagation();
    setQueryDraft('');
    if (filters.searchTerm) {
      onFiltersChange({ ...filters, searchTerm: '' });
    }
    onClearActiveTarget?.();
    onClearAddressFilter?.();
  };

  const handleSelectSuggestion = (item: AutocompleteLocationDto) => {
    const isSymbolSearch =
      item.kind === 'daycare' && /^\d{4,7}$/.test(queryDraft.trim());
    pushRecentSearch({
      ...item,
      matched_by: isSymbolSearch ? 'symbol' : item.matched_by,
    });
    setRecentSearches(loadRecentSearches());
    onRecentSearchesChange?.();
    setQueryDraft('');
    setSuggestions([]);
    setModalOpen(false);
    onSelectAutocompleteSuggestion?.(item);
  };

  const handleSelectRecent = (rec: AutocompleteLocationDto) => {
    setQueryDraft('');
    setSuggestions([]);
    setModalOpen(false);
    if (onSelectAutocompleteSuggestion && (rec.kind === 'city' || rec.kind === 'daycare' || (rec.lat !== null && rec.lon !== null))) {
      onSelectAutocompleteSuggestion(rec);
      return;
    }
    onSearchFreeAddress?.(rec.label_he);
  };

  // גלילה אוטומטית להצעה המודגשת בניווט מקלדת (חצים למעלה/למטה)
  useEffect(() => {
    if (highlightedIdx < 0 || !suggestionsListRef.current) return;
    const el = suggestionsListRef.current.querySelector(
      `[data-usf-idx="${highlightedIdx}"]`
    );
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIdx]);

  const activeKeyboardItems =
    queryDraft.trim().length >= 2 ? suggestions : recentSearches;

  const handleSearchInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    const count = activeKeyboardItems.length;
    if (e.key === 'ArrowDown' && count > 0) {
      e.preventDefault();
      setSearchFocused(true);
      setHighlightedIdx((prev) => (prev < 0 ? 0 : (prev + 1) % count));
      return;
    }
    if (e.key === 'ArrowUp' && count > 0) {
      e.preventDefault();
      setSearchFocused(true);
      setHighlightedIdx((prev) =>
        prev < 0 ? count - 1 : (prev - 1 + count) % count
      );
      return;
    }
    if (e.key === 'Enter' && highlightedIdx >= 0 && highlightedIdx < count) {
      e.preventDefault();
      const chosen = activeKeyboardItems[highlightedIdx];
      setHighlightedIdx(-1);
      if (queryDraft.trim().length >= 2) {
        handleSelectSuggestion(chosen);
      } else {
        handleSelectRecent(chosen);
      }
      return;
    }
    if (e.key === 'Escape' && highlightedIdx >= 0) {
      e.preventDefault();
      e.stopPropagation();
      setHighlightedIdx(-1);
    }
  };

  const handleFreeSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryDraft.trim();
    if (!q) return;
    if (suggestions.length > 0) {
      handleSelectSuggestion(suggestions[0]);
      return;
    }
    pushRecentSearch({
      kind: 'address',
      label_he: q,
      sublabel_he: 'כתובת',
      city_code: 0,
      lat: null,
      lon: null,
    });
    setRecentSearches(loadRecentSearches());
    onRecentSearchesChange?.();
    setQueryDraft('');
    setModalOpen(false);
    if (onSearchFreeAddress) {
      onSearchFreeAddress(q);
    } else {
      onFiltersChange({ ...filters, searchTerm: q });
    }
  };

  const toggleMultiValue = (
    field: 'ageGroups' | 'licensing' | 'subsidy' | 'features',
    val: string
  ) => {
    const current = filters[field];
    const next = current.includes(val)
      ? current.filter((v) => v !== val)
      : [...current, val];
    onFiltersChange({ ...filters, [field]: next });
  };

  const handleResetAll = () => {
    setQueryDraft('');
    setPriceMinText('');
    setPriceMaxText('');
    onFiltersChange({
      searchTerm: '',
      ageGroups: [],
      licensing: [],
      subsidy: [],
      features: [],
      priceMin: null,
      priceMax: null,
      hasPriceOnly: false,
    });
    onClearActiveTarget?.();
    onClearAddressFilter?.();
    if (savedOnly) {
      onToggleSavedOnly?.();
    }
  };

  const sliderMinVal = filters.priceMin ?? PRICE_SLIDER_MIN;
  const sliderMaxVal = filters.priceMax ?? PRICE_SLIDER_MAX;

  const modalContent = modalOpen ? (
    <div
      className="unified-search-filters-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) setModalOpen(false);
      }}
    >
      <div
        className="unified-search-filters-modal"
        role="dialog"
        aria-modal="true"
        aria-label="חיפוש וסינון"
      >
        {/* בר עליון קבוע */}
        <div className="usf-header">
          <button
            type="button"
            className="usf-close-btn"
            aria-label="סגירת חיפוש וסינון"
            onClick={() => setModalOpen(false)}
          >
            ✕
          </button>
          <h2 className="usf-title">חיפוש וסינון</h2>
          <span className="usf-header-spacer" aria-hidden="true" />
        </div>

        {/* גוף נגלל: שורת חיפוש למעלה + פילטרים קומפקטיים למטה */}
        <div
          className="usf-scroll-body"
          ref={modalScrollBodyRef}
          onTouchMove={() => {
            if (
              document.activeElement === modalSearchInputRef.current &&
              modalSearchInputRef.current
            ) {
              modalSearchInputRef.current.blur();
            }
          }}
        >
          <div className="usf-search-section">
            <form className="usf-search-form" onSubmit={handleFreeSearchSubmit}>
              <span className="usf-search-icon" aria-hidden="true">
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                ref={modalSearchInputRef}
                type="text"
                inputMode="search"
                className="usf-search-input"
                aria-label="חיפוש כתובת, יישוב, שם גן או סמל מוסד"
                placeholder={
                  displayedTargetText ||
                  'חיפוש כתובת, יישוב, שם גן או סמל מוסד...'
                }
                value={queryDraft}
                onFocus={() => setSearchFocused(true)}
                onKeyDown={handleSearchInputKeyDown}
                onChange={(e) => {
                  setQueryDraft(e.target.value);
                  setHighlightedIdx(-1);
                }}
              />
              {(queryDraft || displayedTargetText) && (
                <button
                  type="button"
                  className="usf-search-clear-btn"
                  aria-label="ניקוי טקסט חיפוש"
                  onClick={() => {
                    if (queryDraft) {
                      setQueryDraft('');
                      modalSearchInputRef.current?.focus();
                    } else {
                      onClearActiveTarget?.();
                      onClearAddressFilter?.();
                      if (filters.searchTerm) {
                        onFiltersChange({ ...filters, searchTerm: '' });
                      }
                    }
                  }}
                >
                  ✕
                </button>
              )}
            </form>

            {/* הצעות חיפוש / גנים בסביבתי / חיפושים אחרונים */}
            {(searchFocused || queryDraft.trim().length > 0) && (
              <div
                className="usf-suggestions-panel"
                role="listbox"
                aria-label="הצעות חיפוש"
              >
                {queryDraft.trim().length < 2 && onRequestUserLocation && (
                  <button
                    type="button"
                    className="usf-gps-quick-item"
                    onClick={() => {
                      setModalOpen(false);
                      onRequestUserLocation();
                    }}
                  >
                    <span className="usf-gps-icon" aria-hidden="true">
                      🎯
                    </span>
                    <span className="usf-gps-label">
                      {isLocatingUser ? 'מאתר מיקום...' : 'גנים בסביבתי'}
                    </span>
                  </button>
                )}

                {queryDraft.trim().length < 2 && recentSearches.length > 0 && (
                  <div className="usf-recent-block">
                    <div className="usf-recent-header">
                      <span>חיפושים אחרונים</span>
                      <button
                        type="button"
                        className="usf-recent-clear-btn"
                        onClick={() => {
                          clearRecentSearches();
                          setRecentSearches([]);
                          onRecentSearchesChange?.();
                        }}
                      >
                        ניקוי
                      </button>
                    </div>
                    <div
                      className="recent-searches-scroll-list"
                      ref={queryDraft.trim().length < 2 ? suggestionsListRef : undefined}
                    >
                      {recentSearches.map((rec, idx) => (
                        <button
                          key={`${rec.label_he}-${idx}`}
                          type="button"
                          data-usf-idx={idx}
                          aria-selected={
                            queryDraft.trim().length < 2 && highlightedIdx === idx
                          }
                          className={`usf-suggestion-row ${
                            queryDraft.trim().length < 2 && highlightedIdx === idx
                              ? 'highlighted'
                              : ''
                          }`}
                          onMouseEnter={() => setHighlightedIdx(idx)}
                          onClick={() => handleSelectRecent(rec)}
                        >
                          <span className="usf-sug-main">{rec.label_he}</span>
                          <span
                            className={`usf-kind-tag kind-${
                              rec.matched_by === 'symbol' ? 'symbol' : rec.kind
                            }`}
                          >
                            {kindBadgeLabel(rec)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {queryDraft.trim().length >= 2 && loadingSuggestions && (
                  <div className="usf-loading-hint">מחפש...</div>
                )}

                {queryDraft.trim().length >= 2 &&
                  !loadingSuggestions &&
                  suggestions.length === 0 && (
                    <button
                      type="button"
                      className="usf-suggestion-row"
                      onClick={handleFreeSearchSubmit}
                    >
                      <span className="usf-sug-main">
                        חיפוש כתובת: &ldquo;{queryDraft.trim()}&rdquo;
                      </span>
                      <span className="usf-kind-tag kind-address">כתובת</span>
                    </button>
                  )}

                {suggestions.length > 0 && (
                  <div
                    className="usf-suggestions-scroll-list"
                    ref={queryDraft.trim().length >= 2 ? suggestionsListRef : undefined}
                  >
                    {suggestions.map((item, idx) => (
                      <button
                        key={`${item.kind}-${item.city_code}-${item.daycare_id || idx}`}
                        type="button"
                        role="option"
                        data-usf-idx={idx}
                        aria-selected={highlightedIdx === idx}
                        className={`usf-suggestion-row ${
                          highlightedIdx === idx ? 'highlighted' : ''
                        }`}
                        onMouseEnter={() => setHighlightedIdx(idx)}
                        onClick={() => handleSelectSuggestion(item)}
                      >
                        <div className="usf-sug-text-col">
                          <span className="usf-sug-main">{item.label_he}</span>
                          {item.sublabel_he && (
                            <span className="usf-sug-sub">{item.sublabel_he}</span>
                          )}
                        </div>
                        <span
                          className={`usf-kind-tag kind-${
                            item.matched_by === 'symbol' ? 'symbol' : item.kind
                          }`}
                        >
                          {kindBadgeLabel(item)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* סקשן פילטרים נקי ומאורגן */}
          <div className="usf-filters-section" ref={filtersSectionRef}>
            {/* 1. קבוצת גיל — חלוקה נקייה ל-2 קטגוריות אב (0–3 ו-3–6) */}
            <div className="usf-filter-group">
              <h3 className="usf-group-title">גילאים</h3>
              <div
                className="usf-age-two-categories"
                role="group"
                aria-label="סינון לפי גילאים"
              >
                <div className="usf-age-cat-card usf-age-cat-0-3">
                  <div className="usf-age-cat-label">גילאי 0–3 (מעונות ופעוטונים)</div>
                  <div className="usf-age-circles-row">
                    {AGE_GROUP_0_3_SUB_OPTIONS.map((opt) => {
                      const active = filters.ageGroups.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          className={`usf-age-circle-btn ${active ? 'active' : ''}`}
                          onClick={() => toggleMultiValue('ageGroups', opt.value)}
                        >
                          <strong className="usf-age-num">{opt.shortLabel}</strong>
                          <span className="usf-age-hint">{opt.hint}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="usf-age-cat-card usf-age-cat-3-6">
                  <div className="usf-age-cat-label">גילאי 3–6 (גני ילדים)</div>
                  <div className="usf-age-circles-row">
                    {(() => {
                      const active = filters.ageGroups.includes(
                        AGE_GROUP_3_6_OPTION.value
                      );
                      return (
                        <button
                          type="button"
                          aria-pressed={active}
                          className={`usf-age-circle-btn ${active ? 'active' : ''}`}
                          onClick={() =>
                            toggleMultiValue('ageGroups', AGE_GROUP_3_6_OPTION.value)
                          }
                        >
                          <strong className="usf-age-num">
                            {AGE_GROUP_3_6_OPTION.shortLabel}
                          </strong>
                          <span className="usf-age-hint">
                            {AGE_GROUP_3_6_OPTION.hint}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. טווח מחיר חודשי */}
            <div className="usf-filter-group">
              <div className="usf-group-header-inline">
                <h3 className="usf-group-title">טווח מחיר חודשי</h3>
                <button
                  type="button"
                  aria-pressed={Boolean(filters.hasPriceOnly)}
                  className={`usf-has-price-chip ${filters.hasPriceOnly ? 'active' : ''}`}
                  onClick={() =>
                    onFiltersChange({
                      ...filters,
                      hasPriceOnly: !filters.hasPriceOnly,
                    })
                  }
                >
                  💰 רק עם דיווח מחיר
                </button>
              </div>

              <div className="usf-price-boxes-row">
                <label className="usf-price-box">
                  <span className="usf-price-box-lbl">ממחיר (₪)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={50000}
                    placeholder="0"
                    aria-label="מחיר מינימום בשקלים"
                    value={priceMinText}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPriceMinText(raw);
                      const parsed = raw.trim() === '' ? null : Number(raw);
                      if (parsed === null || (Number.isFinite(parsed) && parsed >= 0)) {
                        onFiltersChange({ ...filters, priceMin: parsed });
                      }
                    }}
                  />
                </label>
                <span className="usf-price-sep" aria-hidden="true">
                  —
                </span>
                <label className="usf-price-box">
                  <span className="usf-price-box-lbl">עד מחיר (₪)</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={50000}
                    placeholder="10,000+"
                    aria-label="מחיר מקסימום בשקלים"
                    value={priceMaxText}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPriceMaxText(raw);
                      const parsed = raw.trim() === '' ? null : Number(raw);
                      if (parsed === null || (Number.isFinite(parsed) && parsed >= 0)) {
                        onFiltersChange({ ...filters, priceMax: parsed });
                      }
                    }}
                  />
                </label>
              </div>

              {priceSamplesNis.length >= 3 && (
                <div
                  className="price-histogram-bars"
                  aria-label="התפלגות מחירי המסגרות באזור"
                >
                  {histogramBins.map((b, i) => {
                    const inSelectedRange =
                      b.binMax >= sliderMinVal && b.binMin <= sliderMaxVal;
                    return (
                      <div
                        key={i}
                        className={`price-histogram-bar ${
                          inSelectedRange ? 'in-range' : 'out-of-range'
                        }`}
                        style={{
                          height: `${Math.max(8, b.heightPct)}%`,
                        }}
                      />
                    );
                  })}
                </div>
              )}

              <div className="usf-dual-slider-wrap">
                <input
                  type="range"
                  className="usf-range-input"
                  aria-label="סליידר מחיר מינימום"
                  min={PRICE_SLIDER_MIN}
                  max={PRICE_SLIDER_MAX}
                  step={PRICE_SLIDER_STEP}
                  value={Math.min(PRICE_SLIDER_MAX, Math.max(PRICE_SLIDER_MIN, sliderMinVal))}
                  onChange={(e) => {
                    const nextMin = Math.min(Number(e.target.value), sliderMaxVal);
                    onFiltersChange({
                      ...filters,
                      priceMin: nextMin <= PRICE_SLIDER_MIN ? null : nextMin,
                    });
                  }}
                />
                <input
                  type="range"
                  className="usf-range-input"
                  aria-label="סליידר מחיר מקסימום"
                  min={PRICE_SLIDER_MIN}
                  max={PRICE_SLIDER_MAX}
                  step={PRICE_SLIDER_STEP}
                  value={Math.min(PRICE_SLIDER_MAX, Math.max(PRICE_SLIDER_MIN, sliderMaxVal))}
                  onChange={(e) => {
                    const nextMax = Math.max(Number(e.target.value), sliderMinVal);
                    onFiltersChange({
                      ...filters,
                      priceMax: nextMax >= PRICE_SLIDER_MAX ? null : nextMax,
                    });
                  }}
                />
              </div>

              <div className="usf-price-presets-grid">
                {PRICE_QUICK_PRESETS.map((pr) => {
                  const isActive =
                    (filters.priceMin ?? null) === pr.min &&
                    (filters.priceMax ?? null) === pr.max;
                  return (
                    <button
                      key={pr.label}
                      type="button"
                      aria-pressed={isActive}
                      className={`usf-preset-pill ${isActive ? 'active' : ''}`}
                      onClick={() =>
                        onFiltersChange({
                          ...filters,
                          priceMin: isActive ? null : pr.min,
                          priceMax: isActive ? null : pr.max,
                        })
                      }
                    >
                      {pr.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. מסלול וסבסוד */}
            <div className="usf-filter-group">
              <h3 className="usf-group-title">מסלול וסבסוד</h3>
              <div className="usf-icon-pills-grid">
                {SUBSIDY_PILL_OPTIONS.map((opt) => {
                  const active = filters.subsidy.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      className={`usf-icon-pill ${active ? 'active' : ''}`}
                      onClick={() => toggleMultiValue('subsidy', opt.value)}
                    >
                      <span aria-hidden="true">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. רישוי ופיקוח */}
            <div className="usf-filter-group">
              <h3 className="usf-group-title">רישוי ופיקוח</h3>
              <div className="usf-icon-pills-grid">
                {LICENSING_PILL_OPTIONS.map((opt) => {
                  const active = filters.licensing.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      className={`usf-icon-pill ${active ? 'active' : ''}`}
                      onClick={() => toggleMultiValue('licensing', opt.value)}
                    >
                      <span aria-hidden="true">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5. מאפייני המסגרת */}
            <div className="usf-filter-group">
              <h3 className="usf-group-title">מאפייני המסגרת</h3>
              <div className="usf-icon-pills-grid">
                {FEATURES_PILL_OPTIONS.map((opt) => {
                  const active = filters.features.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      className={`usf-icon-pill ${active ? 'active' : ''}`}
                      onClick={() => toggleMultiValue('features', opt.value)}
                    >
                      <span aria-hidden="true">{opt.icon}</span>
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* בר תחתון קבוע וצף: איפוס + לתוצאות החיפוש */}
        <div className="usf-footer">
          <button
            type="button"
            className="usf-reset-btn"
            disabled={!hasAnyResettableState}
            onClick={handleResetAll}
          >
            איפוס
          </button>
          <button
            type="button"
            className="usf-apply-btn"
            onClick={() => {
              setModalOpen(false);
              onApplyResults?.();
            }}
          >
            לתוצאות החיפוש
            {typeof resultsCount === 'number'
              ? ` (${resultsCount.toLocaleString()})`
              : ''}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (hideTopBar) {
    return typeof document !== 'undefined' && modalContent
      ? createPortal(modalContent, document.body)
      : modalContent;
  }

  return (
    <section
      className="filters-bar-shell unified-single-row-shell"
      aria-label="חיפוש וסינון מסגרות"
    >
      <div className="unified-top-bar-row">
        {/* קפסולת חיפוש וסינון בשורה אחת */}
        <div className="unified-search-capsule">
          <button
            type="button"
            className="unified-search-trigger-area"
            aria-label={
              displayedTargetText
                ? `חיפוש פעיל: ${displayedTargetText} — לחצו לשינוי חיפוש`
                : 'פתיחת חיפוש כתובת, יישוב, שם גן או סמל מוסד'
            }
            onClick={openModalForSearch}
          >
            <svg
              className="unified-search-lead-icon"
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            {displayedTargetText ? (
              <span className="unified-search-active-text">
                {displayedTargetText}
              </span>
            ) : (
              <span className="unified-search-placeholder">
                חיפוש כתובת, רחוב, שכונה, עיר או גן...
              </span>
            )}
          </button>

          {displayedTargetText && (
            <button
              type="button"
              className="unified-inline-clear-btn"
              aria-label="ניקוי יעד החיפוש הפעיל"
              title="ניקוי חיפוש"
              onClick={handleClearCurrentTarget}
            >
              ✕
            </button>
          )}

          <button
            type="button"
            className={`unified-inline-filter-btn ${
              activeFiltersCount > 0 ? 'has-active' : ''
            }`}
            aria-label={
              activeFiltersCount > 0
                ? `פתיחת סינון מסגרות (${activeFiltersCount} מסננים פעילים)`
                : 'פתיחת סינון מסגרות'
            }
            title="סינון מסגרות"
            onClick={openModalForFilters}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="4" y1="6" x2="20" y2="6" />
              <circle cx="9" cy="6" r="2.2" fill="#ffffff" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <circle cx="15" cy="12" r="2.2" fill="#ffffff" />
              <line x1="4" y1="18" x2="20" y2="18" />
              <circle cx="10" cy="18" r="2.2" fill="#ffffff" />
            </svg>
            {activeFiltersCount > 0 && (
              <span
                className="unified-filter-active-dot"
                aria-label={`${activeFiltersCount} מסננים פעילים`}
              />
            )}
          </button>
        </div>

        {/* כפתור שמורים והשוואה קומפקטי לצד שורת החיפוש */}
        {(onToggleSavedOnly || onOpenCompare) && (
          <div className="unified-saved-wrap" ref={savedWrapRef}>
            <button
              type="button"
              className={`unified-saved-btn ${
                savedOnly || savedCount > 0 ? 'has-saved' : ''
              } ${savedOnly ? 'active-filter' : ''}`}
              aria-expanded={savedMenuOpen}
              aria-label={`שמורים והשוואה (${savedCount})`}
              title="מסגרות שמורות והשוואה"
              onClick={() => setSavedMenuOpen((v) => !v)}
            >
              <HeartIcon filled={savedOnly || savedCount > 0} size={17} />
              {savedCount > 0 && (
                <span className="unified-saved-badge">{savedCount}</span>
              )}
            </button>

            {savedMenuOpen && (
              <div
                className="unified-saved-dropdown"
                role="menu"
                aria-label="אפשרויות מסגרות שמורות"
              >
                {onToggleSavedOnly && (
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={savedOnly}
                    className={`saved-menu-item ${savedOnly ? 'active' : ''}`}
                    disabled={savedCount === 0 && !savedOnly}
                    onClick={() => {
                      onToggleSavedOnly();
                      setSavedMenuOpen(false);
                    }}
                  >
                    <span>הצגת שמורים בלבד ({savedCount})</span>
                    {savedOnly && <span>✓</span>}
                  </button>
                )}
                {onOpenCompare && (
                  <button
                    type="button"
                    role="menuitem"
                    className="saved-menu-item"
                    disabled={savedCount < 1}
                    onClick={() => {
                      setSavedMenuOpen(false);
                      onOpenCompare();
                    }}
                  >
                    <span>⚖️ השוואת מסגרות (עד 5)</span>
                  </button>
                )}
                {onClearAllSaved && savedCount > 0 && (
                  <button
                    type="button"
                    role="menuitem"
                    className="saved-menu-item danger"
                    onClick={() => {
                      setSavedMenuOpen(false);
                      onClearAllSaved();
                    }}
                  >
                    <span>🗑️ ניקוי כל השמורים</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {typeof document !== 'undefined' && modalContent
        ? createPortal(modalContent, document.body)
        : modalContent}
    </section>
  );
};
