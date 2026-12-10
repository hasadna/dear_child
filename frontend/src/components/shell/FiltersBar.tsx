import React, { useEffect, useRef, useState } from 'react';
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
    const formatted = Number.isInteger(km) ? String(km) : km.toFixed(1).replace(/\.0$/, '');
    return `${formatted} ק״מ`;
  }
  return `${Math.round(meters)} מ׳`;
}

export interface AddressFilterSummary {
  label: string;
  radiusMeters: number;
  nearbyCount: number;
}

const ADDRESS_RADIUS_OPTIONS: { meters: number; label: string }[] = [
  { meters: 500, label: '500 מ׳' },
  { meters: 1000, label: '1 ק״מ' },
  { meters: 2000, label: '2 ק״מ' },
  { meters: 3000, label: '3 ק״מ' },
  { meters: 5000, label: '5 ק״מ' },
];

interface FiltersBarProps {
  filters: ActiveFilters;
  colorMode: MapColorMode;
  onColorModeChange: (mode: MapColorMode) => void;
  onFiltersChange: (next: ActiveFilters) => void;
  onSelectAutocompleteSuggestion?: (suggestion: AutocompleteLocationDto) => void;
  onSearchFreeAddress?: (addressQuery: string) => void;
  addressFilter?: AddressFilterSummary | null;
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
}

const COLOR_MODE_OPTIONS: {
  value: MapColorMode;
  shortLabel: string;
  label: string;
}[] = [
  {
    value: 'relative_price',
    shortLabel: 'מחיר וסבסוד',
    label: 'רמת מחיר יחסית וסבסוד',
  },
  {
    value: 'supervision_status',
    shortLabel: 'רישוי ופיקוח',
    label: 'סטטוס רישוי ופיקוח רשמי',
  },
  {
    value: 'reports_count',
    shortLabel: 'מספר דיווחים',
    label: 'מספר דיווחי הורים מאומתים',
  },
];

const FILTER_DIALOG_OPTIONS: Record<
  Exclude<
    FilterDialogKey,
    null | 'color_mode' | 'price' | 'radius' | 'saved_menu' | 'mobile_sort'
  >,
  { title: string; options: { value: string; label: string }[] }
> = {
  age_group: {
    title: 'קבוצת גיל',
    options: [
      { value: '0_1', label: 'תינוקות (לידה עד שנה)' },
      { value: '1_2', label: 'פעוטות צעירים (שנה עד שנתיים)' },
      { value: '2_3', label: 'פעוטות בוגרים (שנתיים עד שלוש)' },
      { value: '0_3', label: 'רב-גילי (לידה עד 3)' },
      { value: '3_6', label: 'גני ילדים וצהרונים (גילאי 3–6)' },
    ],
  },
  licensing: {
    title: 'סטטוס רישוי ופיקוח רשמי',
    options: [
      { value: 'valid', label: 'רישיון הפעלה בתוקף (משרד החינוך)' },
      { value: 'in_progress', label: 'בתהליך רישוי (הסדר רציפות)' },
      { value: 'symbol_recognized', label: 'מעון סמל מוכר (משרד העבודה)' },
      { value: 'municipal_verified', label: 'מופיע במאגר מוניציפלי רשמי (GIS)' },
      { value: 'stop_order_active', label: 'צו הפסקה מנהלי פעיל' },
    ],
  },
  subsidy: {
    title: 'מסלול וסבסוד ממשלתי',
    options: [
      { value: 'yes', label: 'מעון סמל מסובסד / תעריף מפוקח' },
      { value: 'no', label: 'מסגרת פרטית (שוק חופשי)' },
      { value: 'tzaharon', label: 'גן עירייה / צהרון מפוקח (גילאי 3–6)' },
    ],
  },
  features: {
    title: 'מאפיינים',
    options: [
      { value: 'includes_nutrition', label: 'כולל הזנה (ארוחות)' },
      { value: 'no_sanctions', label: 'ללא עיצומים כספיים וצווי סגירה' },
      { value: 'includes_friday', label: 'פעיל בימי שישי' },
      { value: 'has_shelter', label: 'קיים ממ״ד / מקלט תקני' },
      { value: 'has_cameras', label: 'קיימות מצלמות (גילאי 0–3)' },
      { value: 'has_phone', label: 'כולל טלפון ליצירת קשר' },
    ],
  },
};

type FilterCategoryKey = Exclude<
  FilterDialogKey,
  null | 'color_mode' | 'price' | 'radius' | 'saved_menu' | 'mobile_sort'
>;

const SORT_MODE_OPTIONS: { value: DaycareSortMode; label: string }[] = [
  { value: 'distance_asc', label: 'הכי קרוב (מרחק)' },
  { value: 'name_asc', label: 'שם המסגרת (א׳–ת׳)' },
  { value: 'price_asc', label: 'מחיר: מהנמוך לגבוה' },
  { value: 'price_desc', label: 'מחיר: מהגבוה לנמוך' },
  { value: 'reports_desc', label: 'מספר דיווחי הורים' },
];

interface DropdownAnchorPos {
  top: number;
  left: number;
  width: number;
}

/**
 * סרגל החיפוש, ההשלמה האוטומטית (Autocomplete), הפילטרים וכפתור צביעת המפה של "ילדי היקר".
 */
export const FiltersBar: React.FC<FiltersBarProps> = ({
  filters,
  colorMode,
  onColorModeChange,
  onFiltersChange,
  onSelectAutocompleteSuggestion,
  onSearchFreeAddress,
  addressFilter,
  onAddressRadiusChange,
  onClearAddressFilter,
  resultsCount,
  sortMode = 'name_asc',
  onSortModeChange,
  savedCount = 0,
  savedOnly = false,
  onToggleSavedOnly,
  onOpenCompare,
  onClearAllSaved,
  onRequestUserLocation,
  isLocatingUser = false,
  priceSamplesNis = [],
}) => {
  const [expanded, setExpanded] = useState(true);
  const [openDialog, setOpenDialog] = useState<FilterDialogKey>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [mobileChipsExpanded, setMobileChipsExpanded] = useState(false);
  const [anchorPos, setAnchorPos] = useState<DropdownAnchorPos | null>(null);
  const [suggestions, setSuggestions] = useState<AutocompleteLocationDto[]>([]);
  const [recentSearches, setRecentSearches] = useState<AutocompleteLocationDto[]>(
    () => loadRecentSearches()
  );
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [highlightedPos, setHighlightedPos] = useState<{
    groupIdx: number;
    itemIdx: number;
  } | null>(null);
  const [radiusUnit, setRadiusUnit] = useState<'km' | 'm'>('km');
  const [radiusInputText, setRadiusInputText] = useState<string>('1');
  const isEditingRadiusRef = useRef<boolean>(false);
  const [priceMinText, setPriceMinText] = useState<string>(
    String(filters.priceMin ?? PRICE_SLIDER_MIN)
  );
  const [priceMaxText, setPriceMaxText] = useState<string>(
    String(filters.priceMax ?? PRICE_SLIDER_MAX)
  );
  const isEditingPriceRef = useRef<boolean>(false);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const keepSuggestionsOpenOnBlurRef = useRef<boolean>(false);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const autocompleteRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isEditingPriceRef.current) return;
    setPriceMinText(String(filters.priceMin ?? PRICE_SLIDER_MIN));
    setPriceMaxText(String(filters.priceMax ?? PRICE_SLIDER_MAX));
  }, [filters.priceMin, filters.priceMax]);

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) {
        clearTimeout(blurTimerRef.current);
      }
    };
  }, []);

  // סגירת חלונית תוצאות החיפוש רק בלחיצה/מגע מחוץ לאזור החיפוש (כך גלילה בתוך התוצאות סוגרת רק את המקלדת במובייל)
  useEffect(() => {
    if (!showSuggestions) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (searchContainerRef.current?.contains(target)) return;
      keepSuggestionsOpenOnBlurRef.current = false;
      setShowSuggestions(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [showSuggestions]);

  const formatRadiusValueForUnit = (meters: number, unit: 'km' | 'm'): string => {
    if (unit === 'km') {
      const km = meters / 1000;
      return Number.isInteger(km)
        ? String(km)
        : km.toFixed(2).replace(/\.?0+$/, '');
    }
    return String(Math.round(meters));
  };

  useEffect(() => {
    if (!addressFilter || isEditingRadiusRef.current) return;
    setRadiusInputText(
      formatRadiusValueForUnit(addressFilter.radiusMeters, radiusUnit)
    );
  }, [addressFilter?.radiusMeters, radiusUnit]);

  const dropdownMenuRef = useRef<HTMLDivElement | null>(null);
  const activeTriggerRef = useRef<HTMLButtonElement | null>(null);

  useModalDismiss(openDialog !== null, () => setOpenDialog(null));
  useModalDismiss(mobileSheetOpen, () => setMobileSheetOpen(false));

  // סגירת dropdown בלחיצה מחוץ לתפריט ולכפתור הפותח
  useEffect(() => {
    if (!openDialog) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (dropdownMenuRef.current?.contains(target)) return;
      if (activeTriggerRef.current?.contains(target)) return;
      setOpenDialog(null);
    };
    const handleViewportChange = () => {
      if (activeTriggerRef.current) {
        setAnchorPos(computeDropdownPos(activeTriggerRef.current));
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [openDialog]);

  useEffect(() => {
    let active = true;
    if (filters.searchTerm.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    fetchAutocompleteLocations(filters.searchTerm).then((list) => {
      if (active) {
        setSuggestions(list);
        setHighlightedPos(null);
      }
    });
    return () => {
      active = false;
    };
  }, [filters.searchTerm]);

  useEffect(() => {
    if (!highlightedPos || !autocompleteRef.current) return;
    const el = autocompleteRef.current.querySelector(
      `[data-ac-pos="${highlightedPos.groupIdx}-${highlightedPos.itemIdx}"]`
    );
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedPos]);

  const activeAutocompleteGroups = React.useMemo(() => {
    const addressGroup = suggestions.filter(
      (s) => s.kind === 'city' || s.kind === 'street' || s.kind === 'address'
    );
    const symbolGroup = suggestions.filter(
      (s) => s.kind === 'daycare' && s.matched_by === 'symbol'
    );
    const daycareGroup = suggestions.filter(
      (s) => s.kind === 'daycare' && s.matched_by !== 'symbol'
    );

    return [
      symbolGroup.length > 0
        ? {
            id: 'symbol',
            ariaLabel: 'סמל מוסד / מעון',
            title: '🔢 סמל מוסד / מעון',
            items: symbolGroup,
          }
        : null,
      addressGroup.length > 0
        ? {
            id: 'address',
            ariaLabel: 'כתובות ויישובים',
            title: '📍 כתובות ויישובים',
            items: addressGroup,
          }
        : null,
      daycareGroup.length > 0
        ? {
            id: 'daycare',
            ariaLabel: 'מסגרות חינוך',
            title: '🏫 מסגרות חינוך',
            items: daycareGroup,
          }
        : null,
    ].filter(Boolean) as {
      id: string;
      ariaLabel: string;
      title: string;
      items: AutocompleteLocationDto[];
    }[];
  }, [suggestions]);

  const histogramBins = React.useMemo(
    () =>
      priceSamplesNis.length > 0
        ? computePriceHistogramBins(
            priceSamplesNis,
            16,
            PRICE_SLIDER_MIN,
            PRICE_SLIDER_MAX
          )
        : [],
    [priceSamplesNis]
  );

  const handleSelectSuggestion = (sug: AutocompleteLocationDto) => {
    setRecentSearches(pushRecentSearch(sug));
    if (filters.searchTerm !== '') {
      onFiltersChange({
        ...filters,
        searchTerm: '',
      });
    }
    setShowSuggestions(false);
    setHighlightedPos(null);
    onSelectAutocompleteSuggestion?.(sug);
  };

  const computeDropdownPos = (btn: HTMLButtonElement): DropdownAnchorPos => {
    const rect = btn.getBoundingClientRect();
    const menuWidth = Math.max(270, Math.min(340, window.innerWidth - 24));
    // ב-RTL עדיף ליישר את הקצה הימני של התפריט לקצה הימני של הכפתור, עם הגנה מיציאה מהמסך
    let left = rect.right - menuWidth;
    if (left < 12) left = 12;
    if (left + menuWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - menuWidth - 12);
    }
    const top = Math.min(rect.bottom + 6, Math.max(12, window.innerHeight - 280));
    return { top, left, width: menuWidth };
  };

  const handleTriggerClick = (
    key: Exclude<FilterDialogKey, null>,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (openDialog === key) {
      setOpenDialog(null);
      return;
    }
    activeTriggerRef.current = e.currentTarget;
    setAnchorPos(computeDropdownPos(e.currentTarget));
    setOpenDialog(key);
  };

  const isPriceFilterActive =
    Boolean(filters.hasPriceOnly) ||
    (filters.priceMin !== null && filters.priceMin !== undefined) ||
    (filters.priceMax !== null && filters.priceMax !== undefined);

  const activeCategoryCount =
    (filters.ageGroups.length > 0 ? 1 : 0) +
    (filters.licensing.length > 0 ? 1 : 0) +
    (filters.subsidy.length > 0 ? 1 : 0) +
    (isPriceFilterActive ? 1 : 0) +
    (filters.features.length > 0 ? 1 : 0);

  const activeColorModeMeta =
    COLOR_MODE_OPTIONS.find((opt) => opt.value === colorMode) ||
    COLOR_MODE_OPTIONS[0];

  const getCategoryValues = (key: FilterCategoryKey): string[] => {
    switch (key) {
      case 'age_group':
        return filters.ageGroups;
      case 'licensing':
        return filters.licensing;
      case 'subsidy':
        return filters.subsidy;
      case 'features':
        return filters.features;
    }
  };

  const toggleDialogOption = (key: FilterCategoryKey, value: string) => {
    const current = getCategoryValues(key);
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];

    onFiltersChange({
      ...filters,
      ageGroups: key === 'age_group' ? next : filters.ageGroups,
      licensing: key === 'licensing' ? next : filters.licensing,
      subsidy: key === 'subsidy' ? next : filters.subsidy,
      features: key === 'features' ? next : filters.features,
    });
  };

  const clearDialogCategory = (key: FilterCategoryKey) => {
    onFiltersChange({
      ...filters,
      ageGroups: key === 'age_group' ? [] : filters.ageGroups,
      licensing: key === 'licensing' ? [] : filters.licensing,
      subsidy: key === 'subsidy' ? [] : filters.subsidy,
      features: key === 'features' ? [] : filters.features,
    });
    setOpenDialog(null);
  };

  // רשימת תגיות פילטרים פעילים להסרה מהירה בקליק בודד
  const activeFilterChips: {
    key: FilterCategoryKey;
    value: string;
    label: string;
  }[] = [];
  (['age_group', 'licensing', 'subsidy', 'features'] as FilterCategoryKey[]).forEach(
    (catKey) => {
      const selectedValues = getCategoryValues(catKey);
      const defs = FILTER_DIALOG_OPTIONS[catKey].options;
      selectedValues.forEach((val) => {
        const found = defs.find((o) => o.value === val);
        if (found) {
          activeFilterChips.push({
            key: catKey,
            value: val,
            label: found.label,
          });
        }
      });
    }
  );

  // רנדור תפריט נפתח צמוד לכפתור (Dropdown Mode — ברירת מחדל)
  const renderDropdownMenu = () => {
    if (!openDialog || !anchorPos) return null;
    const isColorMode = openDialog === 'color_mode';
    const isPrice = openDialog === 'price';
    const isRadius = openDialog === 'radius';
    const isSavedMenu = openDialog === 'saved_menu';
    const isMobileSort = openDialog === 'mobile_sort';
    const currentValues =
      !isColorMode && !isPrice && !isRadius && !isSavedMenu && !isMobileSort
        ? getCategoryValues(openDialog)
        : [];

    const sliderMinVal = filters.priceMin ?? PRICE_SLIDER_MIN;
    const sliderMaxVal = filters.priceMax ?? PRICE_SLIDER_MAX;
    const minPct =
      ((sliderMinVal - PRICE_SLIDER_MIN) /
        (PRICE_SLIDER_MAX - PRICE_SLIDER_MIN)) *
      100;
    const maxPct =
      ((sliderMaxVal - PRICE_SLIDER_MIN) /
        (PRICE_SLIDER_MAX - PRICE_SLIDER_MIN)) *
      100;

    const applyPriceRange = (nextMin: number, nextMax: number) => {
      const clampedMin = Math.max(
        PRICE_SLIDER_MIN,
        Math.min(nextMin, PRICE_SLIDER_MAX)
      );
      const clampedMax = Math.max(
        PRICE_SLIDER_MIN,
        Math.min(nextMax, PRICE_SLIDER_MAX)
      );
      const orderedMin = Math.min(clampedMin, clampedMax);
      const orderedMax = Math.max(clampedMin, clampedMax);
      onFiltersChange({
        ...filters,
        priceMin: orderedMin > PRICE_SLIDER_MIN ? orderedMin : null,
        priceMax: orderedMax < PRICE_SLIDER_MAX ? orderedMax : null,
      });
    };

    const applyCustomRadius = (rawText: string, unit: 'km' | 'm') => {
      isEditingRadiusRef.current = true;
      setRadiusInputText(rawText);
      const trimmed = rawText.trim();
      if (!trimmed) return;
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed) || parsed <= 0) return;
      const rawMeters = unit === 'km' ? parsed * 1000 : parsed;
      // בזמן הקלדה (למשל "5" בדרך ל-"500" במטרים) לא כופים קפיצה ל-50; מעדכנים את המפה רק בערכים חוקיים
      if (rawMeters >= 50 && rawMeters <= 50000) {
        onAddressRadiusChange?.(Math.round(rawMeters));
      }
    };

    const commitCustomRadius = () => {
      isEditingRadiusRef.current = false;
      const parsed = Number(radiusInputText.trim());
      if (!Number.isFinite(parsed) || parsed <= 0) {
        if (addressFilter) {
          setRadiusInputText(
            formatRadiusValueForUnit(addressFilter.radiusMeters, radiusUnit)
          );
        }
        return;
      }
      const rawMeters = radiusUnit === 'km' ? parsed * 1000 : parsed;
      const clampedMeters = Math.round(
        Math.max(50, Math.min(50000, rawMeters))
      );
      onAddressRadiusChange?.(clampedMeters);
      setRadiusInputText(formatRadiusValueForUnit(clampedMeters, radiusUnit));
    };

    const menuTitle = isColorMode
      ? '🎨 צביעת סיכות המפה'
      : isPrice
        ? 'מחיר חודשי (₪)'
        : isRadius
          ? '🏠 רדיוס חיפוש מהכתובת'
          : isSavedMenu
            ? `מסגרות שמורות (${savedCount})`
            : isMobileSort
              ? '⇅ מיון רשימת המסגרות'
              : FILTER_DIALOG_OPTIONS[openDialog].title;

    return createPortal(
      <div
        ref={dropdownMenuRef}
        className="filter-dropdown-menu"
        role="menu"
        aria-label={
          isColorMode ? 'בחירת מצב צביעת סיכות המפה' : menuTitle
        }
        style={{
          top: `${anchorPos.top}px`,
          left: `${anchorPos.left}px`,
          width: `${anchorPos.width}px`,
        }}
      >
        <div className="dropdown-menu-header">
          <span className="dropdown-menu-title-inline">
            {isSavedMenu && (
              <HeartIcon filled={true} size={14} className="inline-heart-svg saved-heart-color" />
            )}
            <span>{menuTitle}</span>
          </span>
          {isPrice && isPriceFilterActive && (
            <button
              type="button"
              className="dropdown-clear-link"
              onClick={() => {
                onFiltersChange({
                  ...filters,
                  priceMin: null,
                  priceMax: null,
                  hasPriceOnly: false,
                });
              }}
            >
              ניקוי
            </button>
          )}
          {!isColorMode &&
            !isPrice &&
            !isRadius &&
            !isSavedMenu &&
            !isMobileSort &&
            currentValues.length > 0 && (
            <button
              type="button"
              className="dropdown-clear-link"
              onClick={() => clearDialogCategory(openDialog)}
            >
              ניקוי
            </button>
          )}
        </div>

        {isPrice ? (
          <div className="price-dropdown-body">
            <div className="price-inputs-row">
              <label className="price-num-field">
                <span>מ-₪</span>
                <input
                  type="number"
                  aria-label="מחיר מינימום בשקלים"
                  min={PRICE_SLIDER_MIN}
                  max={PRICE_SLIDER_MAX}
                  step={PRICE_SLIDER_STEP}
                  value={priceMinText}
                  onChange={(e) => {
                    isEditingPriceRef.current = true;
                    const raw = e.target.value;
                    setPriceMinText(raw);
                    if (raw.trim() === '') return;
                    const val = Number(raw);
                    if (
                      Number.isFinite(val) &&
                      val >= PRICE_SLIDER_MIN &&
                      val <= sliderMaxVal
                    ) {
                      onFiltersChange({
                        ...filters,
                        priceMin: val > PRICE_SLIDER_MIN ? val : null,
                      });
                    }
                  }}
                  onBlur={() => {
                    isEditingPriceRef.current = false;
                    const parsed = Number(priceMinText.trim());
                    if (priceMinText.trim() === '' || !Number.isFinite(parsed)) {
                      onFiltersChange({ ...filters, priceMin: null });
                      setPriceMinText(String(PRICE_SLIDER_MIN));
                      return;
                    }
                    const clamped = Math.max(
                      PRICE_SLIDER_MIN,
                      Math.min(parsed, sliderMaxVal)
                    );
                    onFiltersChange({
                      ...filters,
                      priceMin: clamped > PRICE_SLIDER_MIN ? clamped : null,
                    });
                    setPriceMinText(String(clamped));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                />
              </label>
              <span className="price-dash">—</span>
              <label className="price-num-field">
                <span>עד-₪</span>
                <input
                  type="number"
                  aria-label="מחיר מקסימום בשקלים"
                  min={PRICE_SLIDER_MIN}
                  max={PRICE_SLIDER_MAX}
                  step={PRICE_SLIDER_STEP}
                  value={priceMaxText}
                  onChange={(e) => {
                    isEditingPriceRef.current = true;
                    const raw = e.target.value;
                    setPriceMaxText(raw);
                    if (raw.trim() === '') return;
                    const val = Number(raw);
                    if (
                      Number.isFinite(val) &&
                      val >= sliderMinVal &&
                      val <= PRICE_SLIDER_MAX
                    ) {
                      onFiltersChange({
                        ...filters,
                        priceMax: val < PRICE_SLIDER_MAX ? val : null,
                      });
                    }
                  }}
                  onBlur={() => {
                    isEditingPriceRef.current = false;
                    const parsed = Number(priceMaxText.trim());
                    if (priceMaxText.trim() === '' || !Number.isFinite(parsed)) {
                      onFiltersChange({ ...filters, priceMax: null });
                      setPriceMaxText(String(PRICE_SLIDER_MAX));
                      return;
                    }
                    const clamped = Math.min(
                      PRICE_SLIDER_MAX,
                      Math.max(parsed, sliderMinVal)
                    );
                    onFiltersChange({
                      ...filters,
                      priceMax: clamped < PRICE_SLIDER_MAX ? clamped : null,
                    });
                    setPriceMaxText(String(clamped));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.currentTarget.blur();
                    }
                  }}
                />
              </label>
            </div>

            <div className="price-dual-slider-block">
              {histogramBins.length > 0 ? (
                <svg
                  className="price-histogram-svg"
                  viewBox="0 0 160 36"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label="התפלגות מחירי המסגרות באזור"
                >
                  {histogramBins.map((bin, idx) => {
                    const inRange =
                      bin.binMax > sliderMinVal && bin.binMin <= sliderMaxVal;
                    const barH = Math.max(1.5, (bin.heightPct / 100) * 34);
                    return (
                      <rect
                        key={idx}
                        x={idx * 10 + 1}
                        y={36 - barH}
                        width={8}
                        height={barH}
                        rx={1.5}
                        className={
                          bin.count === 0
                            ? 'hist-bar-empty'
                            : inRange
                              ? 'hist-bar-active'
                              : 'hist-bar-muted'
                        }
                      />
                    );
                  })}
                </svg>
              ) : (
                <div className="price-histogram-empty-note">
                  טרם דווחו מחירים באזור זה להצגת התפלגות.
                </div>
              )}

              <div className="price-dual-slider" dir="ltr">
                <div className="price-range-track" />
                <div
                  className="price-range-fill"
                  style={{
                    left: `${minPct}%`,
                    width: `${Math.max(0, maxPct - minPct)}%`,
                  }}
                />
                <input
                  type="range"
                  aria-label="סליידר מחיר מינימום"
                  className="price-range-input"
                  min={PRICE_SLIDER_MIN}
                  max={PRICE_SLIDER_MAX}
                  step={PRICE_SLIDER_STEP}
                  value={sliderMinVal}
                  onChange={(e) => {
                    const val = Math.min(Number(e.target.value), sliderMaxVal);
                    applyPriceRange(val, sliderMaxVal);
                  }}
                />
                <input
                  type="range"
                  aria-label="סליידר מחיר מקסימום"
                  className="price-range-input"
                  min={PRICE_SLIDER_MIN}
                  max={PRICE_SLIDER_MAX}
                  step={PRICE_SLIDER_STEP}
                  value={sliderMaxVal}
                  onChange={(e) => {
                    const val = Math.max(Number(e.target.value), sliderMinVal);
                    applyPriceRange(sliderMinVal, val);
                  }}
                />
              </div>
            </div>

            <div className="price-scale-labels" dir="ltr">
              <span>₪0</span>
              <span>₪5,000</span>
              <span>₪10,000+</span>
            </div>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={Boolean(filters.hasPriceOnly)}
              className={`dropdown-option-btn ${filters.hasPriceOnly ? 'selected' : ''}`}
              onClick={() =>
                onFiltersChange({
                  ...filters,
                  hasPriceOnly: !filters.hasPriceOnly,
                })
              }
            >
              <span
                className={`dropdown-check-box ${filters.hasPriceOnly ? 'checked' : ''}`}
                aria-hidden="true"
              />
              <span className="dropdown-option-label">
                הצג רק גנים עם דיווח מחיר
              </span>
            </button>

            {typeof resultsCount === 'number' && (
              <button
                type="button"
                className="price-apply-count-btn"
                onClick={() => setOpenDialog(null)}
              >
                {`הצג ${resultsCount.toLocaleString()} מסגרות`}
              </button>
            )}
          </div>
        ) : isRadius && addressFilter ? (
          <div className="radius-dropdown-body">
            <div className="radius-custom-row">
              <input
                type="number"
                className="radius-custom-input"
                aria-label="ערך רדיוס"
                min={radiusUnit === 'km' ? 0.1 : 50}
                max={radiusUnit === 'km' ? 50 : 50000}
                step={radiusUnit === 'km' ? 0.1 : 50}
                value={radiusInputText}
                onChange={(e) => applyCustomRadius(e.target.value, radiusUnit)}
                onBlur={commitCustomRadius}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitCustomRadius();
                  }
                }}
              />
              <div
                className="radius-unit-toggle"
                role="group"
                aria-label="יחידת מידה לרדיוס"
              >
                <button
                  type="button"
                  className={`radius-unit-btn ${radiusUnit === 'm' ? 'active' : ''}`}
                  aria-pressed={radiusUnit === 'm'}
                  onClick={() => {
                    isEditingRadiusRef.current = false;
                    setRadiusUnit('m');
                    setRadiusInputText(
                      formatRadiusValueForUnit(addressFilter.radiusMeters, 'm')
                    );
                  }}
                >
                  מטרים
                </button>
                <button
                  type="button"
                  className={`radius-unit-btn ${radiusUnit === 'km' ? 'active' : ''}`}
                  aria-pressed={radiusUnit === 'km'}
                  onClick={() => {
                    isEditingRadiusRef.current = false;
                    setRadiusUnit('km');
                    setRadiusInputText(
                      formatRadiusValueForUnit(addressFilter.radiusMeters, 'km')
                    );
                  }}
                >
                  ק״מ
                </button>
              </div>
            </div>

            <div className="radius-presets-row">
              {ADDRESS_RADIUS_OPTIONS.map((opt) => (
                <button
                  key={opt.meters}
                  type="button"
                  className={`filter-radius-pill ${
                    addressFilter.radiusMeters === opt.meters ? 'active' : ''
                  }`}
                  onClick={() => {
                    isEditingRadiusRef.current = false;
                    onAddressRadiusChange?.(opt.meters);
                    setRadiusInputText(
                      formatRadiusValueForUnit(opt.meters, radiusUnit)
                    );
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : isSavedMenu ? (
          <div className="dropdown-menu-options">
            {onToggleSavedOnly && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={savedOnly}
                className={`dropdown-option-btn ${savedOnly ? 'selected' : ''}`}
                onClick={() => {
                  onToggleSavedOnly();
                  setOpenDialog(null);
                }}
              >
                <span
                  className={`dropdown-check-box ${savedOnly ? 'checked' : ''}`}
                  aria-hidden="true"
                />
                <span className="dropdown-option-label dropdown-option-with-icon">
                  <HeartIcon filled={savedOnly} size={14} className="inline-heart-svg saved-heart-color" />
                  <span>הצגת השמורים בלבד</span>
                </span>
              </button>
            )}
            {onOpenCompare && (
              <button
                type="button"
                role="menuitem"
                className="dropdown-option-btn"
                disabled={savedCount < 2}
                onClick={() => {
                  setOpenDialog(null);
                  onOpenCompare();
                }}
              >
                <span className="dropdown-option-label">
                  {savedCount >= 2
                    ? `⚖️ השוואת מסגרות (${Math.min(savedCount, 5)})`
                    : '⚖️ השוואת מסגרות (שמרו לפחות 2)'}
                </span>
              </button>
            )}
            {onClearAllSaved && (
              <button
                type="button"
                role="menuitem"
                className="dropdown-option-btn danger-option"
                onClick={() => {
                  setOpenDialog(null);
                  onClearAllSaved();
                }}
              >
                <span className="dropdown-option-label">
                  🗑️ ניקוי כל השמורים
                </span>
              </button>
            )}
          </div>
        ) : isMobileSort && onSortModeChange ? (
          <div className="dropdown-menu-options">
            {SORT_MODE_OPTIONS.filter(
              (opt) => opt.value !== 'distance_asc' || Boolean(addressFilter)
            ).map((opt) => {
              const selected = sortMode === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`dropdown-option-btn ${selected ? 'selected' : ''}`}
                  onClick={() => {
                    onSortModeChange(opt.value);
                    setOpenDialog(null);
                  }}
                >
                  <span
                    className={`dropdown-radio-dot ${selected ? 'checked' : ''}`}
                    aria-hidden="true"
                  />
                  <span className="dropdown-option-label">{opt.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="dropdown-menu-options">
            {isColorMode
              ? COLOR_MODE_OPTIONS.map((opt) => {
                  const selected = colorMode === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={selected}
                      className={`dropdown-option-btn ${selected ? 'selected' : ''}`}
                      onClick={() => {
                        onColorModeChange(opt.value);
                        setOpenDialog(null);
                      }}
                    >
                      <span
                        className={`dropdown-radio-dot ${selected ? 'checked' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="dropdown-option-label">{opt.label}</span>
                    </button>
                  );
                })
              : FILTER_DIALOG_OPTIONS[openDialog as FilterCategoryKey].options.map(
                  (opt) => {
                    const checked = currentValues.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={checked}
                        className={`dropdown-option-btn ${checked ? 'selected' : ''}`}
                        onClick={() =>
                          toggleDialogOption(
                            openDialog as FilterCategoryKey,
                            opt.value
                          )
                        }
                      >
                        <span
                          className={`dropdown-check-box ${checked ? 'checked' : ''}`}
                          aria-hidden="true"
                        />
                        <span className="dropdown-option-label">
                          {opt.label}
                        </span>
                      </button>
                    );
                  }
                )}
          </div>
        )}
      </div>,
      document.body
    );
  };

  return (
    <section className="app-filters-wrapper" aria-label="חיפוש וסינון מסגרות">
      <div className="app-search-bar">
        <button
          type="button"
          className={`filter-icon-btn ${expanded ? 'expanded' : 'collapsed'}`}
          aria-label="פתיחת וסגירת סרגל פילטרים"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          <span className="filter-icon-graphic" aria-hidden="true" />
          {activeCategoryCount > 0 && (
            <span className="count">{activeCategoryCount}</span>
          )}
        </button>

        <div className="input-container" ref={searchContainerRef}>
          <input
            type="text"
            aria-label="חיפוש לפי עיר, רחוב או שם המסגרת"
            placeholder="חיפוש כתובת, יישוב, שם גן או סמל מוסד..."
            value={filters.searchTerm}
            onFocus={() => {
              keepSuggestionsOpenOnBlurRef.current = false;
              if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              setRecentSearches(loadRecentSearches());
              setShowSuggestions(true);
            }}
            onClick={() => {
              keepSuggestionsOpenOnBlurRef.current = false;
              if (blurTimerRef.current) {
                clearTimeout(blurTimerRef.current);
                blurTimerRef.current = null;
              }
              setRecentSearches(loadRecentSearches());
              setShowSuggestions(true);
            }}
            onBlur={() => {
              if (keepSuggestionsOpenOnBlurRef.current) {
                keepSuggestionsOpenOnBlurRef.current = false;
                return;
              }
              if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
              blurTimerRef.current = setTimeout(() => {
                setShowSuggestions(false);
                blurTimerRef.current = null;
              }, 160);
            }}
            onKeyDown={(e) => {
              const hasMenu =
                showSuggestions && activeAutocompleteGroups.length > 0;

              if (e.key === 'Escape' && hasMenu) {
                e.preventDefault();
                setShowSuggestions(false);
                setHighlightedPos(null);
                return;
              }

              if (e.key === 'ArrowDown' && hasMenu) {
                e.preventDefault();
                setHighlightedPos((prev) => {
                  if (!prev) return { groupIdx: 0, itemIdx: 0 };
                  const grp = activeAutocompleteGroups[prev.groupIdx];
                  if (!grp) return { groupIdx: 0, itemIdx: 0 };
                  return {
                    groupIdx: prev.groupIdx,
                    itemIdx: (prev.itemIdx + 1) % grp.items.length,
                  };
                });
                return;
              }

              if (e.key === 'ArrowUp' && hasMenu) {
                e.preventDefault();
                setHighlightedPos((prev) => {
                  if (!prev) {
                    const lastItems = activeAutocompleteGroups[0].items.length;
                    return { groupIdx: 0, itemIdx: lastItems - 1 };
                  }
                  const grp = activeAutocompleteGroups[prev.groupIdx];
                  if (!grp) return { groupIdx: 0, itemIdx: 0 };
                  return {
                    groupIdx: prev.groupIdx,
                    itemIdx:
                      (prev.itemIdx - 1 + grp.items.length) % grp.items.length,
                  };
                });
                return;
              }

              // ב-RTL: חץ שמאלה עובר לקטגוריה הבאה (משמאל), חץ ימינה לקטגוריה הקודמת (מימין)
              if (
                (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
                hasMenu &&
                highlightedPos !== null &&
                activeAutocompleteGroups.length > 1
              ) {
                e.preventDefault();
                const delta = e.key === 'ArrowLeft' ? 1 : -1;
                const totalGroups = activeAutocompleteGroups.length;
                const nextGroupIdx =
                  (highlightedPos.groupIdx + delta + totalGroups) % totalGroups;
                const nextItemsLen =
                  activeAutocompleteGroups[nextGroupIdx].items.length;
                setHighlightedPos({
                  groupIdx: nextGroupIdx,
                  itemIdx: Math.min(highlightedPos.itemIdx, nextItemsLen - 1),
                });
                return;
              }

              if (e.key === 'Enter') {
                if (hasMenu && highlightedPos !== null) {
                  const grp = activeAutocompleteGroups[highlightedPos.groupIdx];
                  const item = grp?.items[highlightedPos.itemIdx];
                  if (item) {
                    e.preventDefault();
                    handleSelectSuggestion(item);
                    return;
                  }
                }
                if (filters.searchTerm.trim().length >= 2) {
                  e.preventDefault();
                  setShowSuggestions(false);
                  setHighlightedPos(null);
                  onSearchFreeAddress?.(filters.searchTerm.trim());
                }
              }
            }}
            onChange={(e) => {
              onFiltersChange({ ...filters, searchTerm: e.target.value });
              setShowSuggestions(true);
              setHighlightedPos(null);
            }}
          />

          {/* כפתור ניקוי מהיר בתוך תיבת החיפוש */}
          {filters.searchTerm.length > 0 && (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="ניקוי טקסט החיפוש"
              onClick={() => {
                onFiltersChange({ ...filters, searchTerm: '' });
                setSuggestions([]);
                setHighlightedPos(null);
              }}
            >
              ✕
            </button>
          )}

          {showSuggestions && activeAutocompleteGroups.length > 0 && (
            <div
              ref={autocompleteRef}
              className="autocomplete-dropdown"
              role="listbox"
              onTouchMove={() => {
                if (document.activeElement instanceof HTMLInputElement) {
                  keepSuggestionsOpenOnBlurRef.current = true;
                  document.activeElement.blur();
                }
              }}
            >
              <div
                className={`autocomplete-columns cols-${activeAutocompleteGroups.length}`}
              >
                {activeAutocompleteGroups.map((group, groupIdx) => (
                  <div
                    key={group.id}
                    className="autocomplete-group"
                    role="group"
                    aria-label={group.ariaLabel}
                  >
                    <div className="autocomplete-group-header">
                      <span>{group.title}</span>
                      <span className="autocomplete-group-count">
                        {group.items.length}
                      </span>
                    </div>
                    <div className="autocomplete-group-list">
                      {group.items.map((sug, itemIdx) => {
                        const isSymbol =
                          sug.kind === 'daycare' && sug.matched_by === 'symbol';
                        const badgeClass = isSymbol
                          ? 'kind-symbol'
                          : sug.kind === 'city'
                            ? 'kind-city'
                            : sug.kind === 'address'
                              ? 'kind-address'
                              : sug.kind === 'street'
                                ? 'kind-street'
                                : 'kind-daycare';
                        const badgeText = isSymbol
                          ? 'סמל'
                          : sug.kind === 'city'
                            ? 'יישוב'
                            : sug.kind === 'address'
                              ? 'כתובת'
                              : sug.kind === 'street'
                                ? 'רחוב'
                                : 'גן';
                        const isHighlighted =
                          highlightedPos?.groupIdx === groupIdx &&
                          highlightedPos?.itemIdx === itemIdx;
                        return (
                          <button
                            key={`${group.id}-${itemIdx}`}
                            type="button"
                            role="option"
                            aria-selected={isHighlighted}
                            data-ac-pos={`${groupIdx}-${itemIdx}`}
                            className={`autocomplete-item ${isHighlighted ? 'highlighted' : ''}`}
                            onMouseEnter={() =>
                              setHighlightedPos({ groupIdx, itemIdx })
                            }
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectSuggestion(sug);
                            }}
                          >
                            <div className="ac-main-line">
                              <span className={`ac-kind-tag ${badgeClass}`}>
                                {badgeText}
                              </span>
                              <span className="ac-text-col">
                                <strong className="ac-primary-text">
                                  {sug.label_he}
                                </strong>
                                {sug.sublabel_he &&
                                  sug.sublabel_he !== sug.label_he && (
                                    <span className="ac-sub-line">
                                      {sug.sublabel_he}
                                    </span>
                                  )}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          {showSuggestions &&
            filters.searchTerm.trim().length < 2 &&
            (Boolean(onRequestUserLocation) || recentSearches.length > 0) && (
              <div
                className="autocomplete-dropdown recent-searches-dropdown"
                role="listbox"
                aria-label="חיפושים מהירים ואחרונים"
                onTouchMove={() => {
                  if (document.activeElement instanceof HTMLInputElement) {
                    keepSuggestionsOpenOnBlurRef.current = true;
                    document.activeElement.blur();
                  }
                }}
              >
                {onRequestUserLocation && (
                  <button
                    type="button"
                    className="autocomplete-item gps-quick-item"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setShowSuggestions(false);
                      onRequestUserLocation();
                    }}
                  >
                    <div className="ac-main-line">
                      <span className="ac-kind-tag kind-address">GPS</span>
                      <span className="ac-text-col">
                        <strong className="ac-primary-text">
                          {isLocatingUser
                            ? '⏳ מאתר את המיקום שלך...'
                            : '🎯 גנים בסביבתי (המיקום שלי)'}
                        </strong>
                      </span>
                    </div>
                  </button>
                )}

                {recentSearches.length > 0 && (
                  <div className="recent-searches-section">
                    <div className="autocomplete-group-header">
                      <span>🕒 חיפושים אחרונים ({recentSearches.length})</span>
                      <button
                        type="button"
                        className="recent-clear-btn"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          clearRecentSearches();
                          setRecentSearches([]);
                        }}
                      >
                        ניקוי
                      </button>
                    </div>
                    <div className="autocomplete-group-list recent-searches-scroll-list">
                      {recentSearches.map((rec, idx) => {
                        const isSymbol =
                          rec.kind === 'daycare' && rec.matched_by === 'symbol';
                        const badgeClass = isSymbol
                          ? 'kind-symbol'
                          : rec.kind === 'city'
                            ? 'kind-city'
                            : rec.kind === 'address'
                              ? 'kind-address'
                              : rec.kind === 'street'
                                ? 'kind-street'
                                : 'kind-daycare';
                        const badgeText = isSymbol
                          ? 'סמל'
                          : rec.kind === 'city'
                            ? 'יישוב'
                            : rec.kind === 'address'
                              ? 'כתובת'
                              : rec.kind === 'street'
                                ? 'רחוב'
                                : 'גן';
                        return (
                          <button
                            key={`recent-${idx}-${rec.kind}-${rec.label_he}`}
                            type="button"
                            className="autocomplete-item"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              handleSelectSuggestion(rec);
                            }}
                          >
                            <div className="ac-main-line">
                              <span className={`ac-kind-tag ${badgeClass}`}>
                                {badgeText}
                              </span>
                              <span className="ac-text-col">
                                <strong className="ac-primary-text">
                                  {rec.label_he}
                                </strong>
                                {rec.sublabel_he &&
                                  rec.sublabel_he !== rec.label_he && (
                                    <span className="ac-sub-line">
                                      {rec.sublabel_he}
                                    </span>
                                  )}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
        </div>
      </div>

      {expanded && (
        <div className="app-filters-tab">
          {/* תצוגת מובייל (<768px): סרגל קומפקטי ללא גלילה רוחבית + שורת כתובת נפרדת */}
          <div className="mobile-filters-controls">
            <div className="mobile-filters-toolbar">
              {/* פינה ימנית קבועה: אייקון סינון סטנדרטי (משפך) בלבד */}
              <button
                type="button"
                className={`mobile-filter-sheet-btn icon-only ${activeCategoryCount > 0 ? 'active' : ''}`}
                aria-expanded={mobileSheetOpen}
                aria-label="פתיחת חלונית סינון מסגרות"
                title="סינון מסגרות"
                onClick={() => {
                  setOpenDialog(null);
                  setMobileSheetOpen(true);
                }}
              >
                <svg
                  width="16"
                  height="16"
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
                {activeCategoryCount > 0 && (
                  <span className="mobile-filter-count-badge">
                    {activeCategoryCount}
                  </span>
                )}
              </button>

              <div className="mobile-toolbar-center">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={openDialog === 'color_mode'}
                  className={`mobile-color-mode-btn icon-only ${colorMode !== 'relative_price' || openDialog === 'color_mode' ? 'open' : ''}`}
                  onClick={(e) => handleTriggerClick('color_mode', e)}
                  aria-label={`בחירת מצב צביעת סיכות המפה במובייל (${activeColorModeMeta.shortLabel})`}
                  title={`צביעת מפה: ${activeColorModeMeta.shortLabel}`}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="13.5" cy="6.5" r="1.2" fill="currentColor" />
                    <circle cx="17.5" cy="10.5" r="1.2" fill="currentColor" />
                    <circle cx="8.5" cy="7.5" r="1.2" fill="currentColor" />
                    <circle cx="6.5" cy="12.5" r="1.2" fill="currentColor" />
                    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.68-.75 1.68-1.68 0-.43-.17-.83-.44-1.13-.29-.31-.44-.71-.44-1.13 0-.93.75-1.68 1.68-1.68H16c3.31 0 6-2.69 6-6 0-4.96-4.49-8.38-10-8.38z" />
                  </svg>
                </button>

                {savedCount > 0 && (
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={openDialog === 'saved_menu'}
                    className={`mobile-saved-chip-btn ${savedOnly || openDialog === 'saved_menu' ? 'active' : ''}`}
                    aria-label={`תפריט מסגרות שמורות והשוואה (${savedCount})`}
                    onClick={(e) => handleTriggerClick('saved_menu', e)}
                  >
                    <HeartIcon filled={true} size={13} className="inline-heart-svg" />
                    <span>({savedCount}) ▾</span>
                  </button>
                )}

                {(activeCategoryCount > 0 ||
                  filters.searchTerm.trim() !== '' ||
                  Boolean(addressFilter)) && (
                  <button
                    type="button"
                    className="mobile-reset-filters-btn icon-only"
                    aria-label="איפוס כל הסינונים"
                    title="איפוס כל הסינונים"
                    onClick={() => {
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
                      onClearAddressFilter?.();
                    }}
                  >
                    <svg
                      width="15"
                      height="15"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                      <path d="M3 3v5h5" />
                    </svg>
                  </button>
                )}
              </div>

              {/* פינה שמאלית קבועה: אייקון מיון ממורכז בלבד */}
              {onSortModeChange && (
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={openDialog === 'mobile_sort'}
                  className={`mobile-sort-icon-btn ${sortMode !== 'name_asc' || openDialog === 'mobile_sort' ? 'active' : ''}`}
                  aria-label="מיון רשימת המסגרות במובייל"
                  title="מיון רשימה"
                  onClick={(e) => handleTriggerClick('mobile_sort', e)}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m3 8 4-4 4 4" />
                    <path d="M7 4v16" />
                    <path d="m21 16-4 4-4-4" />
                    <path d="M17 20V4" />
                  </svg>
                </button>
              )}
            </div>

            {addressFilter && (
              <div className="mobile-address-row" aria-label="כתובת ורדיוס נבחרים">
                <span className="mobile-address-label" title={addressFilter.label}>
                  🏠 {addressFilter.label}
                </span>
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={openDialog === 'radius'}
                  className="mobile-radius-btn"
                  onClick={(e) => handleTriggerClick('radius', e)}
                >
                  {formatRadiusCompact(addressFilter.radiusMeters)} ▾
                </button>
                {onClearAddressFilter && (
                  <button
                    type="button"
                    className="mobile-address-clear-btn"
                    aria-label="הסרת כתובת נבחרת"
                    onClick={() => {
                      if (openDialog === 'radius') setOpenDialog(null);
                      onClearAddressFilter();
                    }}
                  >
                    ✕
                  </button>
                )}
              </div>
            )}
          </div>

          {/* תצוגת דסקטופ וטאבלט (>=768px): שורת פילטרים מלאה */}
          <div className="filter-row desktop-filter-row">
            <div className="filter-chips-group">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openDialog === 'age_group'}
                className={`filter-selector ${filters.ageGroups.length > 0 ? 'active' : ''} ${openDialog === 'age_group' ? 'open' : ''}`}
                onClick={(e) => handleTriggerClick('age_group', e)}
              >
                גיל{' '}
                {filters.ageGroups.length > 0
                  ? `(${filters.ageGroups.length})`
                  : ''}
              </button>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openDialog === 'licensing'}
                className={`filter-selector ${filters.licensing.length > 0 ? 'active' : ''} ${openDialog === 'licensing' ? 'open' : ''}`}
                onClick={(e) => handleTriggerClick('licensing', e)}
              >
                רישוי{' '}
                {filters.licensing.length > 0
                  ? `(${filters.licensing.length})`
                  : ''}
              </button>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openDialog === 'subsidy'}
                className={`filter-selector ${filters.subsidy.length > 0 ? 'active' : ''} ${openDialog === 'subsidy' ? 'open' : ''}`}
                onClick={(e) => handleTriggerClick('subsidy', e)}
              >
                מסלול{' '}
                {filters.subsidy.length > 0 ? `(${filters.subsidy.length})` : ''}
              </button>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openDialog === 'price'}
                className={`filter-selector ${isPriceFilterActive ? 'active' : ''} ${openDialog === 'price' ? 'open' : ''}`}
                onClick={(e) => handleTriggerClick('price', e)}
              >
                מחיר{' '}
                {filters.priceMin !== null &&
                filters.priceMin !== undefined &&
                filters.priceMax !== null &&
                filters.priceMax !== undefined
                  ? `(₪${filters.priceMin.toLocaleString()}–₪${filters.priceMax.toLocaleString()})`
                  : filters.priceMin !== null && filters.priceMin !== undefined
                    ? `(מ-₪${filters.priceMin.toLocaleString()})`
                    : filters.priceMax !== null && filters.priceMax !== undefined
                      ? `(עד ₪${filters.priceMax.toLocaleString()})`
                      : filters.hasPriceOnly
                        ? '(עם מחיר)'
                        : ''}
              </button>
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={openDialog === 'features'}
                className={`filter-selector ${filters.features.length > 0 ? 'active' : ''} ${openDialog === 'features' ? 'open' : ''}`}
                onClick={(e) => handleTriggerClick('features', e)}
              >
                מאפיינים{' '}
                {filters.features.length > 0
                  ? `(${filters.features.length})`
                  : ''}
              </button>

              {savedCount > 0 && (
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={openDialog === 'saved_menu'}
                  className={`filter-selector saved-filter-selector ${savedOnly ? 'active' : ''} ${openDialog === 'saved_menu' ? 'open' : ''}`}
                  aria-label={`תפריט מסגרות שמורות והשוואה (${savedCount})`}
                  onClick={(e) => handleTriggerClick('saved_menu', e)}
                >
                  <HeartIcon filled={true} size={14} className="inline-heart-svg" />
                  <span>שמורים ({savedCount})</span>
                </button>
              )}

              {addressFilter && (
                <div className="radius-selector-group">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={openDialog === 'radius'}
                    className={`filter-selector radius-selector-btn active ${openDialog === 'radius' ? 'open' : ''}`}
                    onClick={(e) => handleTriggerClick('radius', e)}
                  >
                    🏠 רדיוס: {formatRadiusCompact(addressFilter.radiusMeters)} (
                    {addressFilter.nearbyCount} גנים)
                  </button>
                  {onClearAddressFilter && (
                    <button
                      type="button"
                      className="radius-selector-clear"
                      aria-label="הסרת סינון כתובת ורדיוס"
                      onClick={() => {
                        if (openDialog === 'radius') setOpenDialog(null);
                        onClearAddressFilter();
                      }}
                    >
                      ✕
                    </button>
                  )}
                </div>
              )}

              {(activeCategoryCount > 0 ||
                filters.searchTerm.trim() !== '' ||
                Boolean(addressFilter)) && (
                <button
                  type="button"
                  className="reset-all-filters-btn"
                  onClick={() => {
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
                    onClearAddressFilter?.();
                  }}
                >
                  ✕ איפוס סינון
                </button>
              )}
            </div>

            {/* כפתור צביעת מפה בצד שמאל של שורת הפילטרים בצבע מובחן */}
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={openDialog === 'color_mode'}
              className={`color-mode-selector ${openDialog === 'color_mode' ? 'open' : ''}`}
              onClick={(e) => handleTriggerClick('color_mode', e)}
              aria-label="בחירת מצב צביעת סיכות המפה"
            >
              <span>🎨 צביעת מפה: {activeColorModeMeta.shortLabel}</span>
            </button>
          </div>

          {(activeFilterChips.length > 0 || isPriceFilterActive) && (
            <div className="active-filter-chips-wrapper">
              <div
                className={`active-filter-chips-row ${mobileChipsExpanded ? 'mobile-expanded' : ''}`}
                aria-label="סינונים פעילים"
              >
                {isPriceFilterActive && (
                  <span className="active-filter-chip">
                    <span>
                      {filters.priceMin != null || filters.priceMax != null
                        ? `מחיר: ₪${(filters.priceMin ?? PRICE_SLIDER_MIN).toLocaleString()}–₪${(filters.priceMax ?? PRICE_SLIDER_MAX).toLocaleString()}`
                        : 'רק גנים עם דיווח מחיר'}
                    </span>
                    <button
                      type="button"
                      className="active-filter-chip-remove"
                      aria-label="הסרת סינון מחיר"
                      onClick={() =>
                        onFiltersChange({
                          ...filters,
                          priceMin: null,
                          priceMax: null,
                          hasPriceOnly: false,
                        })
                      }
                    >
                      ✕
                    </button>
                  </span>
                )}
                {activeFilterChips.map((chip) => (
                  <span
                    key={`${chip.key}-${chip.value}`}
                    className="active-filter-chip"
                  >
                    <span>{chip.label}</span>
                    <button
                      type="button"
                      className="active-filter-chip-remove"
                      aria-label={`הסרת סינון: ${chip.label}`}
                      onClick={() => toggleDialogOption(chip.key, chip.value)}
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
              {activeFilterChips.length + (isPriceFilterActive ? 1 : 0) > 1 && (
                <button
                  type="button"
                  className="mobile-chips-expand-btn"
                  aria-expanded={mobileChipsExpanded}
                  aria-label={
                    mobileChipsExpanded
                      ? 'כיווץ רשימת הסינונים הפעילים לשורה אחת'
                      : 'הרחבת כל הסינונים הפעילים'
                  }
                  onClick={() => setMobileChipsExpanded((v) => !v)}
                >
                  {mobileChipsExpanded ? '▴' : '▾'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {renderDropdownMenu()}

      {mobileSheetOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="mobile-filters-sheet-overlay"
            onClick={() => setMobileSheetOpen(false)}
          >
            <div
              className="mobile-filters-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="סינון מסגרות"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mobile-sheet-header">
                <h3>סינון מסגרות</h3>
                <button
                  type="button"
                  className="mobile-sheet-close-btn"
                  aria-label="סגירת חלונית הסינון"
                  onClick={() => setMobileSheetOpen(false)}
                >
                  ✕
                </button>
              </div>

              <div className="mobile-sheet-body">
                {(['age_group', 'licensing', 'subsidy'] as const).map(
                  (sectionKey) => {
                    const meta = FILTER_DIALOG_OPTIONS[sectionKey];
                    const selected =
                      sectionKey === 'age_group'
                        ? filters.ageGroups
                        : sectionKey === 'licensing'
                          ? filters.licensing
                          : filters.subsidy;
                    return (
                      <div key={sectionKey} className="mobile-sheet-section">
                        <div className="mobile-sheet-section-title">
                          {meta.title}
                        </div>
                        <div className="mobile-sheet-chips">
                          {meta.options.map((opt) => {
                            const isChecked = selected.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                className={`mobile-sheet-chip ${isChecked ? 'selected' : ''}`}
                                aria-pressed={isChecked}
                                onClick={() =>
                                  toggleDialogOption(sectionKey, opt.value)
                                }
                              >
                                {isChecked ? '✓ ' : ''}
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }
                )}

                <div className="mobile-sheet-section">
                  <div className="mobile-sheet-section-title">
                    מחיר חודשי (₪)
                  </div>
                  {histogramBins.length > 0 && (
                    <svg
                      className="price-histogram-svg mobile-price-histogram"
                      viewBox="0 0 160 36"
                      preserveAspectRatio="none"
                      role="img"
                      aria-label="התפלגות מחירי המסגרות באזור"
                    >
                      {histogramBins.map((bin, idx) => {
                        const curMin = filters.priceMin ?? PRICE_SLIDER_MIN;
                        const curMax = filters.priceMax ?? PRICE_SLIDER_MAX;
                        const inRange =
                          bin.binMax > curMin && bin.binMin <= curMax;
                        const barH = Math.max(1.5, (bin.heightPct / 100) * 34);
                        return (
                          <rect
                            key={idx}
                            x={idx * 10 + 1}
                            y={36 - barH}
                            width={8}
                            height={barH}
                            rx={1.5}
                            className={
                              bin.count === 0
                                ? 'hist-bar-empty'
                                : inRange
                                  ? 'hist-bar-active'
                                  : 'hist-bar-muted'
                            }
                          />
                        );
                      })}
                    </svg>
                  )}
                  <div className="price-inputs-row">
                    <label className="price-num-field">
                      <span>מ-₪</span>
                      <input
                        type="number"
                        aria-label="מחיר מינימום בשקלים במובייל"
                        min={PRICE_SLIDER_MIN}
                        max={PRICE_SLIDER_MAX}
                        step={PRICE_SLIDER_STEP}
                        value={priceMinText}
                        onChange={(e) => {
                          isEditingPriceRef.current = true;
                          const raw = e.target.value;
                          setPriceMinText(raw);
                          if (raw.trim() === '') return;
                          const nextMin = Number(raw);
                          const curMax = filters.priceMax ?? PRICE_SLIDER_MAX;
                          if (
                            Number.isFinite(nextMin) &&
                            nextMin >= PRICE_SLIDER_MIN &&
                            nextMin <= curMax
                          ) {
                            onFiltersChange({
                              ...filters,
                              priceMin: nextMin <= PRICE_SLIDER_MIN ? null : nextMin,
                            });
                          }
                        }}
                        onBlur={() => {
                          isEditingPriceRef.current = false;
                          const parsed = Number(priceMinText.trim());
                          const curMax = filters.priceMax ?? PRICE_SLIDER_MAX;
                          if (priceMinText.trim() === '' || !Number.isFinite(parsed)) {
                            onFiltersChange({ ...filters, priceMin: null });
                            setPriceMinText(String(PRICE_SLIDER_MIN));
                            return;
                          }
                          const clamped = Math.max(
                            PRICE_SLIDER_MIN,
                            Math.min(parsed, curMax)
                          );
                          onFiltersChange({
                            ...filters,
                            priceMin: clamped <= PRICE_SLIDER_MIN ? null : clamped,
                          });
                          setPriceMinText(String(clamped));
                        }}
                      />
                    </label>
                    <span className="price-dash">—</span>
                    <label className="price-num-field">
                      <span>עד-₪</span>
                      <input
                        type="number"
                        aria-label="מחיר מקסימום בשקלים במובייל"
                        min={PRICE_SLIDER_MIN}
                        max={PRICE_SLIDER_MAX}
                        step={PRICE_SLIDER_STEP}
                        value={priceMaxText}
                        onChange={(e) => {
                          isEditingPriceRef.current = true;
                          const raw = e.target.value;
                          setPriceMaxText(raw);
                          if (raw.trim() === '') return;
                          const nextMax = Number(raw);
                          const curMin = filters.priceMin ?? PRICE_SLIDER_MIN;
                          if (
                            Number.isFinite(nextMax) &&
                            nextMax >= curMin &&
                            nextMax <= PRICE_SLIDER_MAX
                          ) {
                            onFiltersChange({
                              ...filters,
                              priceMax: nextMax >= PRICE_SLIDER_MAX ? null : nextMax,
                            });
                          }
                        }}
                        onBlur={() => {
                          isEditingPriceRef.current = false;
                          const parsed = Number(priceMaxText.trim());
                          const curMin = filters.priceMin ?? PRICE_SLIDER_MIN;
                          if (priceMaxText.trim() === '' || !Number.isFinite(parsed)) {
                            onFiltersChange({ ...filters, priceMax: null });
                            setPriceMaxText(String(PRICE_SLIDER_MAX));
                            return;
                          }
                          const clamped = Math.min(
                            PRICE_SLIDER_MAX,
                            Math.max(parsed, curMin)
                          );
                          onFiltersChange({
                            ...filters,
                            priceMax: clamped >= PRICE_SLIDER_MAX ? null : clamped,
                          });
                          setPriceMaxText(String(clamped));
                        }}
                      />
                    </label>
                  </div>
                  <div className="price-sliders-stack">
                    <label className="price-slider-row">
                      <span>מינימום</span>
                      <input
                        type="range"
                        min={PRICE_SLIDER_MIN}
                        max={PRICE_SLIDER_MAX}
                        step={PRICE_SLIDER_STEP}
                        value={filters.priceMin ?? PRICE_SLIDER_MIN}
                        onChange={(e) => {
                          const nextMin = Number(e.target.value);
                          const curMax = filters.priceMax ?? PRICE_SLIDER_MAX;
                          onFiltersChange({
                            ...filters,
                            priceMin:
                              nextMin <= PRICE_SLIDER_MIN
                                ? null
                                : Math.min(nextMin, curMax),
                          });
                        }}
                      />
                    </label>
                    <label className="price-slider-row">
                      <span>מקסימום</span>
                      <input
                        type="range"
                        min={PRICE_SLIDER_MIN}
                        max={PRICE_SLIDER_MAX}
                        step={PRICE_SLIDER_STEP}
                        value={filters.priceMax ?? PRICE_SLIDER_MAX}
                        onChange={(e) => {
                          const nextMax = Number(e.target.value);
                          const curMin = filters.priceMin ?? PRICE_SLIDER_MIN;
                          onFiltersChange({
                            ...filters,
                            priceMax:
                              nextMax >= PRICE_SLIDER_MAX
                                ? null
                                : Math.max(nextMax, curMin),
                          });
                        }}
                      />
                    </label>
                  </div>
                  <label className="mobile-sheet-checkbox">
                    <input
                      type="checkbox"
                      checked={Boolean(filters.hasPriceOnly)}
                      onChange={(e) =>
                        onFiltersChange({
                          ...filters,
                          hasPriceOnly: e.target.checked,
                        })
                      }
                    />
                    <span>הצג רק מסגרות עם דיווח מחיר</span>
                  </label>
                </div>

                <div className="mobile-sheet-section">
                  <div className="mobile-sheet-section-title">
                    {FILTER_DIALOG_OPTIONS.features.title}
                  </div>
                  <div className="mobile-sheet-chips">
                    {FILTER_DIALOG_OPTIONS.features.options.map((opt) => {
                      const isChecked = filters.features.includes(opt.value);
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          className={`mobile-sheet-chip ${isChecked ? 'selected' : ''}`}
                          aria-pressed={isChecked}
                          onClick={() => toggleDialogOption('features', opt.value)}
                        >
                          {isChecked ? '✓ ' : ''}
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mobile-sheet-footer">
                <button
                  type="button"
                  className="mobile-sheet-apply-btn"
                  onClick={() => setMobileSheetOpen(false)}
                >
                  {typeof resultsCount === 'number'
                    ? `הצג ${resultsCount.toLocaleString()} מסגרות`
                    : 'החל סינון'}
                </button>
                <button
                  type="button"
                  className="mobile-sheet-reset-btn"
                  onClick={() => {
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
                    onClearAddressFilter?.();
                  }}
                >
                  איפוס הכול
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </section>
  );
};
