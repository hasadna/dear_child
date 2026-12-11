import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader, MapColorMode } from './components/shell/AppHeader';
import { ActiveFilters, FiltersBar } from './components/shell/FiltersBar';
import { HomeLandingView } from './components/shell/HomeLandingView';
import { DaycareListTable } from './components/shell/DaycareListTable';
import { ErrorBoundary } from './components/shell/ErrorBoundary';
import { hasOpenModalInStack } from './components/shell/useModalDismiss';
import { OnboardingModal } from './components/shell/OnboardingModal';
import { ParentGuideModal } from './components/shell/ParentGuideModal';
import { TermsAndPrivacyModal } from './components/shell/TermsAndPrivacyModal';
import { ApiAndMcpModal } from './components/shell/ApiAndMcpModal';
import { FeedbackModal } from './components/shell/FeedbackModal';
import {
  AddressPin,
  DaycareMap,
  MapFlyToTarget,
  MapViewportBounds,
} from './components/map/DaycareMap';

import { DaycareProfileModal } from './components/daycare/DaycareProfileModal';
import { DaycareCompareModal } from './components/daycare/DaycareCompareModal';
import { ParentReportWizardModal } from './components/crowdsourcing/ParentReportWizardModal';
import { CorrectionRequestModal } from './components/crowdsourcing/CorrectionRequestModal';

const AdminDashboardModal = lazy(() =>
  import('./components/admin/AdminDashboardModal').then((m) => ({
    default: m.AdminDashboardModal,
  }))
);
import {
  AutocompleteLocationDto,
  DaycareDetailDto,
  fetchDaycareDetails,
  fetchDaycaresList,
  filterDaycaresClientSide,
  geocodeFreeAddress,
  prefetchDaycareDetails,
} from './services/api-client';
import {
  DaycareSortMode,
  loadSavedDaycareIds,
  parseWorkspaceUrlParams,
  saveSavedDaycareIds,
  serializeWorkspaceUrlParams,
  sortDaycares,
  toggleSavedDaycareId,
} from './utils/discovery-helpers';
import { downloadDaycaresExcel } from './utils/excel-export';

function distanceMeters(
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

function boundsFromRadius(
  lat: number,
  lon: number,
  radiusMeters: number
): [[number, number], [number, number]] {
  const padded = radiusMeters * 1.02;
  const dLat = padded / 111320;
  const dLon =
    padded / (111320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  return [
    [lat - dLat, lon - dLon],
    [lat + dLat, lon + dLon],
  ];
}

function computeRobustCityBounds(
  daycares: DaycareDetailDto[]
): [[number, number], [number, number]] | null {
  if (daycares.length < 2) return null;
  const lats = daycares.map((d) => d.lat).sort((a, b) => a - b);
  const lons = daycares.map((d) => d.lon).sort((a, b) => a - b);
  const midIdx = Math.floor(lats.length / 2);
  const medLat = lats[midIdx];
  const medLon = lons[midIdx];

  // שימוש באחוזונים 5%-95% + גידור מקסימלי סביב החציון כדי שקואורדינטה חריגה אחת לא תמתח את המפה על כל האזור
  const lowIdx = Math.floor((lats.length - 1) * 0.05);
  const highIdx = Math.ceil((lats.length - 1) * 0.95);
  const maxHalfSpan = 0.045;
  const minLat = Math.max(lats[lowIdx], medLat - maxHalfSpan);
  const maxLat = Math.min(lats[highIdx], medLat + maxHalfSpan);
  const minLon = Math.max(lons[lowIdx], medLon - maxHalfSpan);
  const maxLon = Math.min(lons[highIdx], medLon + maxHalfSpan);

  if (maxLat - minLat < 0.005 || maxLon - minLon < 0.005) {
    return [
      [medLat - 0.012, medLon - 0.015],
      [medLat + 0.012, medLon + 0.015],
    ];
  }
  return [
    [minLat, minLon],
    [maxLat, maxLon],
  ];
}

const DearChildWorkspace: React.FC = () => {
  const initialUrlState = useMemo(
    () =>
      typeof window !== 'undefined'
        ? parseWorkspaceUrlParams(window.location.search)
        : null,
    []
  );

  const [allDaycares, setAllDaycares] = useState<DaycareDetailDto[]>([]);
  const [isLoadingDaycares, setIsLoadingDaycares] = useState<boolean>(true);
  const [colorMode, setColorMode] = useState<MapColorMode>('relative_price');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [visitedIds, setVisitedIds] = useState<string[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    const local = loadSavedDaycareIds();
    const fromUrl =
      typeof window !== 'undefined'
        ? parseWorkspaceUrlParams(window.location.search).savedIdsFromUrl
        : [];
    if (fromUrl.length > 0) {
      return saveSavedDaycareIds([...fromUrl, ...local]);
    }
    return local;
  });
  const [savedOnly, setSavedOnly] = useState<boolean>(() =>
    Boolean(
      initialUrlState &&
        (initialUrlState.savedOnly ||
          initialUrlState.savedIdsFromUrl.length > 0)
    )
  );
  const [sortMode, setSortMode] = useState<DaycareSortMode>(() => {
    if (initialUrlState?.sortMode) return initialUrlState.sortMode;
    if (initialUrlState?.addressPin) return 'distance_asc';
    return 'name_asc';
  });
  const [flyToTarget, setFlyToTarget] = useState<MapFlyToTarget | null>(() =>
    initialUrlState?.addressPin
      ? {
          lat: initialUrlState.addressPin.lat,
          lon: initialUrlState.addressPin.lon,
          bounds: boundsFromRadius(
            initialUrlState.addressPin.lat,
            initialUrlState.addressPin.lon,
            initialUrlState.addressRadiusMeters ?? 1000
          ),
          maxZoom: 17,
        }
      : null
  );
  const [addressPin, setAddressPin] = useState<AddressPin | null>(
    () => initialUrlState?.addressPin ?? null
  );
  const [activeTargetLabel, setActiveTargetLabel] = useState<string | null>(
    () => initialUrlState?.addressPin?.label ?? null
  );
  const [areaBoundaryGeoJson, setAreaBoundaryGeoJson] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [addressRadiusMeters, setAddressRadiusMeters] = useState<number>(
    () => initialUrlState?.addressRadiusMeters ?? 1000
  );
  const [isRadiusActive, setIsRadiusActive] = useState<boolean>(() =>
    Boolean(initialUrlState?.addressPin)
  );
  const [viewportBounds, setViewportBounds] =
    useState<MapViewportBounds | null>(null);

  // תצוגה מאוחדת ללפטופ ומובייל: ברירת מחדל מפה נקייה, עם מעבר למשולב או רשימה מלאה
  const [mobilePane, setMobilePane] = useState<'split' | 'list' | 'map'>('map');
  // מסך בית נקי (דף נחיתה רך): מופיע בכניסה רגילה ללא פרמטרי שיתוף ב-URL
  const [isHomeLanding, setIsHomeLanding] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    const hasDeepLinkParam =
      params.has('daycare') ||
      params.has('saved') ||
      params.has('admin') ||
      params.has('addr') ||
      params.has('lat') ||
      params.has('age') ||
      params.has('lic') ||
      params.has('sub') ||
      params.has('feat') ||
      params.has('pmin') ||
      params.has('pmax') ||
      params.has('hp');
    return !hasDeepLinkParam;
  });
  const [searchModalTrigger, setSearchModalTrigger] = useState<{
    focus: 'search' | 'filters';
    nonce: number;
  } | null>(null);
  const [recentSearchesVersion, setRecentSearchesVersion] = useState<number>(0);
  const [pullRefreshPx, setPullRefreshPx] = useState<number>(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState<boolean>(false);
  const pullTouchRef = useRef<{
    startX: number;
    startY: number;
    eligible: boolean;
  } | null>(null);

  // מודאלים
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const [parentGuideOpen, setParentGuideOpen] = useState<boolean>(false);
  const [termsOpen, setTermsOpen] = useState<boolean>(false);
  const [apiMcpOpen, setApiMcpOpen] = useState<boolean>(false);
  const [feedbackOpen, setFeedbackOpen] = useState<boolean>(false);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [adminOpen, setAdminOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('admin') === '1';
  });
  const [profileDaycare, setProfileDaycare] =
    useState<DaycareDetailDto | null>(null);
  const [profileNavList, setProfileNavList] = useState<DaycareDetailDto[]>([]);
  const [isLocatingUser, setIsLocatingUser] = useState<boolean>(false);
  const [locationNoticeHe, setLocationNoticeHe] = useState<string | null>(null);
  const locationToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [reportModalState, setReportModalState] = useState<{
    open: boolean;
    daycare: DaycareDetailDto | null;
    withdrawMode: boolean;
  }>({
    open: false,
    daycare: null,
    withdrawMode: false,
  });
  const [correctionDaycare, setCorrectionDaycare] =
    useState<DaycareDetailDto | null>(null);

  const [filters, setFilters] = useState<ActiveFilters>(() => ({
    searchTerm: '',
    ageGroups: initialUrlState?.ageGroups ?? [],
    licensing: initialUrlState?.licensing ?? [],
    subsidy: initialUrlState?.subsidy ?? [],
    features: initialUrlState?.features ?? [],
    priceMin: initialUrlState?.priceMin ?? null,
    priceMax: initialUrlState?.priceMax ?? null,
    hasPriceOnly: initialUrlState?.hasPriceOnly ?? false,
  }));

  const markVisited = (id: string) => {
    setVisitedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const handleToggleSaveId = (id: string) => {
    setSavedIds((prev) => {
      const next = toggleSavedDaycareId(id, prev);
      if (next.length === 0) {
        setSavedOnly(false);
      }
      return next;
    });
  };

  const handleClearAllSaved = () => {
    setSavedIds([]);
    saveSavedDaycareIds([]);
    setSavedOnly(false);
    setCompareOpen(false);
  };

  const activeProfileIdRef = useRef<string | null>(null);

  const closeProfileModal = () => {
    activeProfileIdRef.current = null;
    setProfileDaycare(null);
    setProfileNavList([]);
  };

  const showLocationNotice = (msg: string) => {
    setLocationNoticeHe(msg);
    if (locationToastTimerRef.current) {
      clearTimeout(locationToastTimerRef.current);
    }
    locationToastTimerRef.current = setTimeout(() => {
      setLocationNoticeHe(null);
    }, 4500);
  };

  // פתיחת כרטיס גן מלא עם טעינת נתוני 5 הבלוקים מה-Backend ושמירת Snapshot של הרשימה לדפדוף "הקודם / הבא"
  const handleOpenFullProfile = async (
    daycare: DaycareDetailDto,
    options?: { preserveNavList?: boolean; snapshotList?: DaycareDetailDto[] }
  ) => {
    activeProfileIdRef.current = daycare.id;
    markVisited(daycare.id);
    if (!options?.preserveNavList) {
      const baseList = options?.snapshotList ?? [];
      if (baseList.some((d) => d.id === daycare.id)) {
        setProfileNavList(baseList);
      } else {
        setProfileNavList([daycare]);
      }
    }
    setProfileDaycare(daycare);
    const detailed = await fetchDaycareDetails(daycare.id);
    if (detailed && activeProfileIdRef.current === daycare.id) {
      setProfileDaycare(detailed);
    }
  };

  useEffect(() => {
    let active = true;
    fetchDaycaresList()
      .then((items) => {
        if (!active) return;
        setAllDaycares(items);

        // תמיכה בקישור שיתוף ישיר (?daycare=<id>)
        const params = new URLSearchParams(window.location.search);
        const sharedDaycareId = params.get('daycare');
        if (sharedDaycareId) {
          const found = items.find((it) => it.id === sharedDaycareId);
          if (found) {
            setSelectedId(found.id);
            setFlyToTarget({ lat: found.lat, lon: found.lon, zoom: 18 });
            handleOpenFullProfile(found);
            return;
          }
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingDaycares(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);

  // סינון לפני פילטר מחיר — עבור היסטוגרמת התפלגות המחירים החיה באזור
  const baseNonPriceFiltered = useMemo(
    () =>
      filterDaycaresClientSide(allDaycares, {
        ...filters,
        searchTerm: '',
        priceMin: null,
        priceMax: null,
        hasPriceOnly: false,
      }),
    [allDaycares, filters]
  );

  // הקלדה בשורת החיפוש (Autocomplete) לא מסננת או מעלימה גנים מהמפה ומהרשימה בזמן ההקלדה — רק בחירה או פילטרים מסננים
  const filteredItems = useMemo(() => {
    const base = filterDaycaresClientSide(allDaycares, {
      ...filters,
      searchTerm: '',
    });
    if (!savedOnly) return base;
    return base.filter((it) => savedSet.has(it.id));
  }, [allDaycares, filters, savedOnly, savedSet]);

  // אם הסינון הפעיל הסיר את הגן הנבחר מהתוצאות (וכרטיס הגן אינו פתוח), מנקים את הבחירה
  useEffect(() => {
    if (!selectedId || profileDaycare || isLoadingDaycares) return;
    if (!filteredItems.some((it) => it.id === selectedId)) {
      setSelectedId(null);
    }
  }, [selectedId, filteredItems, profileDaycare, isLoadingDaycares]);

  // סנכרון רשימת המוסדות בצד ימין:
  // 1) כשמצב "שמורים בלבד" פעיל ללא כתובת — מציגים את כלל המסגרות השמורות
  // 2) כשיש כתובת + רדיוס פעילים — הרדיוס גובר על גבולות המפה (אפשרות א׳)
  // 3) כשאין כתובת — הרשימה מסונכרנת דינמית לגבולות המפה הנראים
  const tableItems = useMemo(() => {
    if (addressPin && isRadiusActive) {
      return filteredItems.filter(
        (item) =>
          distanceMeters(addressPin.lat, addressPin.lon, item.lat, item.lon) <=
          addressRadiusMeters
      );
    }
    if (savedOnly) {
      return filteredItems;
    }
    if (!viewportBounds) {
      return filteredItems;
    }
    return filteredItems.filter(
      (item) =>
        item.lat >= viewportBounds.south &&
        item.lat <= viewportBounds.north &&
        item.lon >= viewportBounds.west &&
        item.lon <= viewportBounds.east
    );
  }, [
    filteredItems,
    addressPin,
    isRadiusActive,
    addressRadiusMeters,
    viewportBounds,
    savedOnly,
  ]);

  const areaPriceSamplesNis = useMemo(() => {
    const areaSubset =
      addressPin && isRadiusActive
        ? baseNonPriceFiltered.filter(
            (item) =>
              distanceMeters(
                addressPin.lat,
                addressPin.lon,
                item.lat,
                item.lon
              ) <= addressRadiusMeters
          )
        : viewportBounds
          ? baseNonPriceFiltered.filter(
              (item) =>
                item.lat >= viewportBounds.south &&
                item.lat <= viewportBounds.north &&
                item.lon >= viewportBounds.west &&
                item.lon <= viewportBounds.east
            )
          : baseNonPriceFiltered;
    return areaSubset
      .map((it) => it.headline_price_nis)
      .filter((p): p is number => p !== null);
  }, [
    baseNonPriceFiltered,
    addressPin,
    isRadiusActive,
    addressRadiusMeters,
    viewportBounds,
  ]);

  const orderedTableItems = useMemo(
    () =>
      sortDaycares(
        tableItems,
        sortMode,
        addressPin,
        sortMode === 'name_asc'
      ),
    [tableItems, sortMode, addressPin]
  );

  const savedDaycareObjects = useMemo(
    () =>
      savedIds
        .map((id) => allDaycares.find((d) => d.id === id))
        .filter((d): d is DaycareDetailDto => Boolean(d)),
    [savedIds, allDaycares]
  );

  // סנכרון היסטוריית הדפדפן (Back במובייל ובלפטופ מחזיר לדף הנחיתה במקום לצאת מהאתר או לחזור ל-URL ישן)
  const prevHomeLandingRef = useRef<boolean>(isHomeLanding);
  const resetToHomeRef = useRef<(opts?: { fromPopState?: boolean }) => void>(
    () => {}
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isHomeLanding) {
      try {
        window.history.replaceState(
          { ...(window.history.state || {}), __yhView: 'home' },
          '',
          window.location.pathname
        );
      } catch {
        // ignore
      }
    }
    const onPopState = (ev: PopStateEvent) => {
      if (hasOpenModalInStack()) return;
      if (ev.state?.__yhView === 'home') {
        resetToHomeRef.current({ fromPopState: true });
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      prevHomeLandingRef.current = isHomeLanding;
      return;
    }
    const wasHome = prevHomeLandingRef.current;
    prevHomeLandingRef.current = isHomeLanding;
    if (wasHome && !isHomeLanding && window.history.state?.__yhView !== 'workspace') {
      try {
        window.history.pushState(
          { ...(window.history.state || {}), __yhView: 'workspace' },
          '',
          window.location.pathname
        );
      } catch {
        // ignore
      }
    }
  }, [isHomeLanding]);

  // סנכרון URL קל עם Debounce לשיתוף חיפושים ופילטרים (רק כשנמצאים בתצוגת המפה/רשימה ולא בדף הנחיתה)
  useEffect(() => {
    if (typeof window === 'undefined' || isHomeLanding) return;
    const timer = setTimeout(() => {
      const qs = serializeWorkspaceUrlParams({
        filters,
        sortMode,
        savedOnly,
        addressPin,
        addressRadiusMeters,
        daycareId: profileDaycare?.id ?? null,
        admin: adminOpen,
      });
      const nextUrl = qs
        ? `${window.location.pathname}?${qs}`
        : window.location.pathname;
      const currentUrl = `${window.location.pathname}${window.location.search}`;
      if (nextUrl !== currentUrl) {
        window.history.replaceState(
          { ...(window.history.state || {}), __yhView: 'workspace' },
          '',
          nextUrl
        );
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [
    isHomeLanding,
    filters,
    sortMode,
    savedOnly,
    addressPin,
    addressRadiusMeters,
    profileDaycare?.id,
    adminOpen,
  ]);

  // חישוב חציון המחיר הפרטי לפי רשימת המוסדות המסוננת הפעילה (כולל רדיוס כתובת אם נבחרה)
  const areaMedianPriceNis = useMemo<number | null>(() => {
    const privatePrices = tableItems
      .filter((it) => !it.is_subsidized && it.headline_price_nis !== null)
      .map((it) => it.headline_price_nis as number)
      .sort((a, b) => a - b);

    if (privatePrices.length === 0) return null;
    const mid = Math.floor(privatePrices.length / 2);
    return privatePrices.length % 2 === 1
      ? privatePrices[mid]
      : Math.round((privatePrices[mid - 1] + privatePrices[mid]) / 2);
  }, [tableItems]);

  const cityMedianPriceNis = areaMedianPriceNis ?? 5400;

  const handleSelectIdFromTable = (id: string | null) => {
    setSelectedId(id);
    if (id) {
      const target = allDaycares.find((d) => d.id === id);
      if (target) {
        setFlyToTarget({ lat: target.lat, lon: target.lon, zoom: 18 });
      }
    }
  };

  const handleAutocompleteSelect = async (
    suggestion: AutocompleteLocationDto
  ) => {
    setIsHomeLanding(false);
    if (suggestion.kind === 'daycare') {
      setAddressPin(null);
      setIsRadiusActive(false);
      setAreaBoundaryGeoJson(null);
      setActiveTargetLabel(suggestion.label_he);
      if (suggestion.lat !== null && suggestion.lon !== null) {
        setFlyToTarget({
          lat: suggestion.lat,
          lon: suggestion.lon,
          zoom: 18,
        });
      }
      if (suggestion.daycare_id) {
        setSelectedId(suggestion.daycare_id);
        const found = allDaycares.find((d) => d.id === suggestion.daycare_id);
        if (found) {
          void handleOpenFullProfile(found);
        } else {
          activeProfileIdRef.current = suggestion.daycare_id;
          const detailed = await fetchDaycareDetails(suggestion.daycare_id);
          if (detailed && activeProfileIdRef.current === suggestion.daycare_id) {
            setProfileDaycare(detailed);
          }
        }
      }
      return;
    }

    if (suggestion.kind === 'city') {
      setSelectedId(null);
      setAddressPin(null);
      setIsRadiusActive(false);
      setAreaBoundaryGeoJson(null);
      setActiveTargetLabel(suggestion.label_he);
      setFilters((prev) => ({ ...prev, searchTerm: '' }));

      // מיקוד ראשוני מיידי בזמן שגבול העיר הרשמי נמשך מ-Nominatim/Cache
      const cityDaycares = allDaycares.filter(
        (d) => d.city_code === suggestion.city_code
      );
      const robustBounds = computeRobustCityBounds(cityDaycares);
      if (robustBounds) {
        setFlyToTarget({
          lat: (robustBounds[0][0] + robustBounds[1][0]) / 2,
          lon: (robustBounds[0][1] + robustBounds[1][1]) / 2,
          bounds: robustBounds,
          maxZoom: 14,
        });
      } else if (suggestion.lat !== null && suggestion.lon !== null) {
        setFlyToTarget({
          lat: suggestion.lat,
          lon: suggestion.lon,
          zoom: 13,
        });
      }

      // משיכת תיבת הגבולות הרשמית + פוליגון גבול היישוב להדגשה במפה ומיקוד מדויק
      const geocodedCity = await geocodeFreeAddress(
        suggestion.label_he,
        suggestion.city_code,
        'city'
      );
      if (geocodedCity) {
        if (geocodedCity.geojson) {
          setAreaBoundaryGeoJson(geocodedCity.geojson);
        }
        if (geocodedCity.bbox) {
          setFlyToTarget({
            lat: geocodedCity.lat,
            lon: geocodedCity.lon,
            bounds: geocodedCity.bbox,
            maxZoom: 14,
          });
        }
      }
      setMobilePane((prev) => (prev === 'list' ? 'map' : prev));
      return;
    }

    if (suggestion.kind === 'neighborhood') {
      setSelectedId(null);
      setAddressPin(null);
      setIsRadiusActive(false);
      setAreaBoundaryGeoJson(null);
      setActiveTargetLabel(suggestion.label_he);
      setFilters((prev) => ({ ...prev, searchTerm: '' }));

      if (suggestion.lat !== null && suggestion.lon !== null) {
        setFlyToTarget({
          lat: suggestion.lat,
          lon: suggestion.lon,
          bounds: boundsFromRadius(suggestion.lat, suggestion.lon, 950),
          maxZoom: 15,
        });
      }

      const geocodedNb = await geocodeFreeAddress(
        suggestion.label_he,
        suggestion.city_code,
        'neighborhood'
      );
      if (geocodedNb) {
        setAreaBoundaryGeoJson(geocodedNb.geojson ?? null);
        setFlyToTarget({
          lat: geocodedNb.lat,
          lon: geocodedNb.lon,
          bounds:
            geocodedNb.bbox ??
            boundsFromRadius(geocodedNb.lat, geocodedNb.lon, 950),
          maxZoom: 15,
        });
      }
      setMobilePane((prev) => (prev === 'list' ? 'map' : prev));
      return;
    }

    if (suggestion.kind === 'street') {
      // רחוב (ללא מספר בית): צביעת תוואי הרחוב בלבד — ללא סיכה אדומה וללא עיגול רדיוס אוטומטי
      setSelectedId(null);
      setActiveTargetLabel(suggestion.label_he);
      setFilters((prev) => ({ ...prev, searchTerm: '' }));
      const geocodedStreet = await geocodeFreeAddress(
        suggestion.label_he,
        suggestion.city_code,
        'street'
      );
      const lat = geocodedStreet?.lat ?? suggestion.lat;
      const lon = geocodedStreet?.lon ?? suggestion.lon;
      if (lat !== null && lon !== null) {
        setAreaBoundaryGeoJson(geocodedStreet?.geojson ?? null);
        setAddressPin({
          label: suggestion.label_he,
          lat,
          lon,
          showRedPin: false,
        });
        setIsRadiusActive(false);
        setSortMode('distance_asc');
        setFlyToTarget({
          lat,
          lon,
          bounds:
            geocodedStreet?.bbox ?? boundsFromRadius(lat, lon, 600),
          maxZoom: 16,
        });
        setMobilePane((prev) => (prev === 'list' ? 'map' : prev));
      }
      return;
    }

    // כתובת מדויקת (עם מספר בית): סיכה אדומה + עיגול רדיוס בלבד — ללא צביעת כל הרחוב
    setSelectedId(null);
    setActiveTargetLabel(suggestion.label_he);
    setFilters((prev) => ({ ...prev, searchTerm: '' }));
    const geocoded = await geocodeFreeAddress(
      suggestion.label_he,
      suggestion.city_code,
      'address'
    );
    const lat = geocoded?.lat ?? suggestion.lat;
    const lon = geocoded?.lon ?? suggestion.lon;
    if (lat !== null && lon !== null) {
      setAreaBoundaryGeoJson(null);
      setAddressPin({
        label: suggestion.label_he,
        lat,
        lon,
        showRedPin: true,
      });
      setIsRadiusActive(true);
      setSortMode('distance_asc');
      setFlyToTarget({
        lat,
        lon,
        bounds: boundsFromRadius(lat, lon, addressRadiusMeters),
        maxZoom: 17,
      });
      setMobilePane((prev) => (prev === 'list' ? 'map' : prev));
    }
  };

  const handleSearchFreeAddress = async (addressQuery: string) => {
    setIsHomeLanding(false);
    setActiveTargetLabel(addressQuery);
    const hasHouseNumber = /\d/.test(addressQuery);
    const geocoded = await geocodeFreeAddress(
      addressQuery,
      undefined,
      hasHouseNumber ? 'address' : undefined
    );
    if (geocoded) {
      setSelectedId(null);
      setFilters((prev) => ({ ...prev, searchTerm: '' }));
      const geoType = String(geocoded.geojson?.type || '');
      const isAreaPolygon =
        geoType === 'Polygon' || geoType === 'MultiPolygon';
      const isStreetLine =
        geoType === 'LineString' || geoType === 'MultiLineString';

      if (!hasHouseNumber && isAreaPolygon) {
        // חיפוש שכונה או עיר: מדגישים את גבולות הפוליגון ללא סיכה אדומה וללא רדיוס
        setAreaBoundaryGeoJson(geocoded.geojson ?? null);
        setAddressPin(null);
        setIsRadiusActive(false);
        setFlyToTarget({
          lat: geocoded.lat,
          lon: geocoded.lon,
          bounds:
            geocoded.bbox ??
            boundsFromRadius(geocoded.lat, geocoded.lon, 1200),
          maxZoom: 15,
        });
      } else if (!hasHouseNumber && isStreetLine) {
        // חיפוש רחוב ללא מספר בית: מדגישים את תוואי הרחוב ללא סיכה אדומה
        setAreaBoundaryGeoJson(geocoded.geojson ?? null);
        setAddressPin({
          label: geocoded.label_he,
          lat: geocoded.lat,
          lon: geocoded.lon,
          showRedPin: false,
        });
        setIsRadiusActive(false);
        setSortMode('distance_asc');
        setFlyToTarget({
          lat: geocoded.lat,
          lon: geocoded.lon,
          bounds:
            geocoded.bbox ??
            boundsFromRadius(geocoded.lat, geocoded.lon, 600),
          maxZoom: 16,
        });
      } else {
        // כתובת מדויקת: סיכה אדומה + עיגול רדיוס בלבד ללא צביעת הרחוב
        setAreaBoundaryGeoJson(null);
        setAddressPin({
          label: geocoded.label_he,
          lat: geocoded.lat,
          lon: geocoded.lon,
          showRedPin: true,
        });
        setIsRadiusActive(true);
        setSortMode('distance_asc');
        setFlyToTarget({
          lat: geocoded.lat,
          lon: geocoded.lon,
          bounds: boundsFromRadius(
            geocoded.lat,
            geocoded.lon,
            addressRadiusMeters
          ),
          maxZoom: 17,
        });
      }
      setMobilePane((prev) => (prev === 'list' ? 'map' : prev));
    }
  };

  // התמקדות במיקום ה-GPS הנוכחי של המשתמש בדפדפן בלבד (מהיר, עם אינדיקציית טעינה וללא שמירת קואורדינטות בשום שרת — Zero-PII)
  const handleRequestUserLocation = () => {
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      showLocationNotice(
        'איתור מיקום זמין בגישה מאובטחת (HTTPS) או מ-localhost.'
      );
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      showLocationNotice('הדפדפן אינו תומך באיתור מיקום אוטומטי.');
      return;
    }
    if (isLocatingUser) return;
    setIsLocatingUser(true);
    setLocationNoticeHe(null);

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocatingUser(false);
        setIsHomeLanding(false);
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setSelectedId(null);
        setAreaBoundaryGeoJson(null);
        setActiveTargetLabel('המיקום שלי');
        setAddressPin({ label: 'המיקום שלי', lat, lon, showRedPin: true });
        setIsRadiusActive(true);
        setSortMode('distance_asc');
        setFlyToTarget({
          lat,
          lon,
          bounds: boundsFromRadius(lat, lon, addressRadiusMeters),
          maxZoom: 17,
        });
        setMobilePane((prev) => (prev === 'list' ? 'map' : prev));
      },
      (err) => {
        setIsLocatingUser(false);
        if (err?.code === 1) {
          showLocationNotice(
            'לא ניתנה הרשאת מיקום — אשרו גישה למיקום בהגדרות הדפדפן.'
          );
        } else if (err?.code === 2) {
          showLocationNotice('לא ניתן לאתר מיקום — ודאו ששירותי המיקום (GPS) פעילים.');
        } else {
          showLocationNotice('איתור המיקום ארך זמן רב מדי — נסו שוב או חפשו כתובת.');
        }
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 300000 }
    );
  };

  const handleClearAddressPin = () => {
    setAddressPin(null);
    setIsRadiusActive(false);
    setAreaBoundaryGeoJson(null);
    setActiveTargetLabel(null);
    setSelectedId(null);
    setSortMode((prev) =>
      prev === 'distance_asc' || prev === 'distance_desc' ? 'name_asc' : prev
    );
  };

  const handleResetAllFilters = () => {
    setFilters({
      searchTerm: '',
      ageGroups: [],
      licensing: [],
      subsidy: [],
      features: [],
      priceMin: null,
      priceMax: null,
      hasPriceOnly: false,
    });
    setSavedOnly(false);
    handleClearAddressPin();
  };

  // לחיצה על הלוגו "ילדי היקר" או Back מדף המפה: חזרה מלאה למסך הבית הנקי
  const handleResetToHome = (opts?: { fromPopState?: boolean }) => {
    setFilters({
      searchTerm: '',
      ageGroups: [],
      licensing: [],
      subsidy: [],
      features: [],
      priceMin: null,
      priceMax: null,
      hasPriceOnly: false,
    });
    setSavedOnly(false);
    setAddressPin(null);
    setIsRadiusActive(false);
    setAreaBoundaryGeoJson(null);
    setActiveTargetLabel(null);
    setAddressRadiusMeters(1000);
    setSelectedId(null);
    setHoveredId(null);
    setSortMode('name_asc');
    setColorMode('relative_price');
    setMobilePane('map');
    setIsHomeLanding(true);
    closeProfileModal();
    setCompareOpen(false);
    setReportModalState({ open: false, daycare: null, withdrawMode: false });
    setCorrectionDaycare(null);
    setOnboardingOpen(false);
    setParentGuideOpen(false);
    setTermsOpen(false);
    setApiMcpOpen(false);
    setFeedbackOpen(false);
    setAdminOpen(false);
    setFlyToTarget({
      lat: 31.5,
      lon: 34.95,
      bounds: [
        [29.49, 34.26],
        [33.34, 35.89],
      ],
    });
    if (typeof window !== 'undefined' && !opts?.fromPopState) {
      window.history.replaceState(
        { __yhView: 'home' },
        '',
        window.location.pathname
      );
    }
  };
  resetToHomeRef.current = handleResetToHome;

  const handleAddressRadiusChange = (nextRadiusMeters: number) => {
    setAddressRadiusMeters(nextRadiusMeters);
    setIsRadiusActive(true);
    if (addressPin) {
      setFlyToTarget({
        lat: addressPin.lat,
        lon: addressPin.lon,
        bounds: boundsFromRadius(
          addressPin.lat,
          addressPin.lon,
          nextRadiusMeters
        ),
        maxZoom: 17,
      });
    }
  };

  const handleReportSubmitted = (updatedDaycare: DaycareDetailDto | null) => {
    if (updatedDaycare) {
      setAllDaycares((prev) =>
        prev.map((d) => (d.id === updatedDaycare.id ? updatedDaycare : d))
      );
      if (profileDaycare?.id === updatedDaycare.id) {
        setProfileDaycare(updatedDaycare);
      }
    } else {
      fetchDaycaresList().then(setAllDaycares);
    }
  };

  // בדסקטופ: לחיצה על Esc כשאין אף חלון פתוח מבטלת את הסימון של הגן הנבחר
  useEffect(() => {
    const anyModalOpen =
      Boolean(profileDaycare) ||
      reportModalState.open ||
      Boolean(correctionDaycare) ||
      onboardingOpen ||
      parentGuideOpen ||
      termsOpen ||
      apiMcpOpen ||
      feedbackOpen ||
      compareOpen ||
      adminOpen;
    if (!selectedId || anyModalOpen) return;
    const handleEscClearSelection = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', handleEscClearSelection);
    return () => window.removeEventListener('keydown', handleEscClearSelection);
  }, [
    selectedId,
    profileDaycare,
    reportModalState.open,
    correctionDaycare,
    onboardingOpen,
    parentGuideOpen,
    termsOpen,
    apiMcpOpen,
    feedbackOpen,
    compareOpen,
    adminOpen,
  ]);

  const hasAnyActiveFilter =
    filters.ageGroups.length > 0 ||
    filters.licensing.length > 0 ||
    filters.subsidy.length > 0 ||
    filters.features.length > 0 ||
    filters.priceMin !== null ||
    filters.priceMax !== null ||
    Boolean(filters.hasPriceOnly) ||
    savedOnly ||
    Boolean(addressPin);

  const activeNavList =
    profileNavList.length > 0 ? profileNavList : orderedTableItems;
  const profileIndex = profileDaycare
    ? activeNavList.findIndex((d) => d.id === profileDaycare.id)
    : -1;
  const navigateProfileBy = (delta: number) => {
    if (profileIndex < 0) return;
    const nextIdx = profileIndex + delta;
    if (nextIdx < 0 || nextIdx >= activeNavList.length) return;
    const target = activeNavList[nextIdx];
    setSelectedId(target.id);
    setFlyToTarget({ lat: target.lat, lon: target.lon, zoom: 17 });
    void handleOpenFullProfile(target, { preserveNavList: true });
  };

  // ייצוא תוצאות החיפוש לקובץ Excel מעוצב (.xlsx) בעברית (RTL)
  const handleExportExcel = () => {
    void downloadDaycaresExcel(tableItems);
  };

  // מחוות Pull-to-Refresh במובייל (גרירה מלמעלה למטה מחוץ לקנבס המפה כשבראש הגלילה)
  const isTouchEligibleForPullRefresh = (target: EventTarget | null): boolean => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return false;
    if (!(target instanceof HTMLElement)) return false;
    // גרירה בתוך המפה עצמה מזיזה את המפה ולא מרעננת את הדף
    if (target.closest('.leaflet-map-canvas')) return false;
    // מוודאים שכל אלמנט אב נגלל נמצא בראש הגלילה (scrollTop === 0)
    let el: HTMLElement | null = target;
    while (el && el !== document.body) {
      if (el.scrollTop > 2) return false;
      el = el.parentElement;
    }
    return true;
  };

  const handleRootTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isPullRefreshing || e.touches.length !== 1) return;
    const touch = e.touches[0];
    pullTouchRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      eligible: isTouchEligibleForPullRefresh(e.target),
    };
  };

  const handleRootTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const st = pullTouchRef.current;
    if (!st || !st.eligible || isPullRefreshing || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dy = touch.clientY - st.startY;
    const dx = touch.clientX - st.startX;
    if (dy <= 0) {
      if (pullRefreshPx > 0) setPullRefreshPx(0);
      return;
    }
    if (Math.abs(dx) > dy * 0.85) {
      st.eligible = false;
      setPullRefreshPx(0);
      return;
    }
    if (dy > 14) {
      const damped = Math.min(96, Math.round((dy - 14) * 0.55));
      setPullRefreshPx(damped);
    }
  };

  const handleRootTouchEnd = () => {
    pullTouchRef.current = null;
    if (isPullRefreshing) return;
    if (pullRefreshPx >= 64) {
      setIsPullRefreshing(true);
      setPullRefreshPx(60);
      window.location.reload();
      return;
    }
    setPullRefreshPx(0);
  };

  return (
    <div
      className="app-root"
      onTouchStart={handleRootTouchStart}
      onTouchMove={handleRootTouchMove}
      onTouchEnd={handleRootTouchEnd}
      onTouchCancel={handleRootTouchEnd}
    >
      {(pullRefreshPx > 0 || isPullRefreshing) && (
        <div
          className={`mobile-pull-refresh-indicator ${
            pullRefreshPx >= 64 || isPullRefreshing ? 'ready' : ''
          }`}
          style={{ transform: `translate(-50%, ${Math.min(58, pullRefreshPx - 16)}px)` }}
          role="status"
          aria-live="polite"
        >
          <span
            className={`pull-refresh-spinner ${isPullRefreshing ? 'spinning' : ''}`}
            aria-hidden="true"
          >
            ↻
          </span>
          {isPullRefreshing && <span className="pull-refresh-text">מרענן...</span>}
        </div>
      )}
      <AppHeader
        hideReportCta={isHomeLanding}
        onResetToHome={handleResetToHome}
        onOpenReportModal={() =>
          setReportModalState({
            open: true,
            daycare: null,
            withdrawMode: false,
          })
        }
        onOpenOnboardingModal={() => setOnboardingOpen(true)}
        onOpenParentGuideModal={() => setParentGuideOpen(true)}
        onOpenTermsModal={() => setTermsOpen(true)}
        onOpenApiMcpModal={() => setApiMcpOpen(true)}
        onOpenFeedbackModal={() => setFeedbackOpen(true)}
        onExportExcel={handleExportExcel}
      />

      <main className="main-workspace">
        <FiltersBar
          filters={filters}
          colorMode={colorMode}
          onColorModeChange={setColorMode}
          onFiltersChange={setFilters}
          onSelectAutocompleteSuggestion={handleAutocompleteSelect}
          onSearchFreeAddress={handleSearchFreeAddress}
          activeTargetLabel={activeTargetLabel}
          onClearActiveTarget={handleClearAddressPin}
          addressFilter={
            addressPin
              ? {
                  label: addressPin.label,
                  radiusMeters: addressRadiusMeters,
                  nearbyCount: tableItems.length,
                }
              : null
          }
          onAddressRadiusChange={handleAddressRadiusChange}
          onClearAddressFilter={handleClearAddressPin}
          resultsCount={tableItems.length}
          sortMode={sortMode}
          onSortModeChange={setSortMode}
          savedCount={savedIds.length}
          savedOnly={savedOnly}
          onToggleSavedOnly={() => setSavedOnly((v) => !v)}
          onOpenCompare={() => setCompareOpen(true)}
          onClearAllSaved={handleClearAllSaved}
          onRequestUserLocation={handleRequestUserLocation}
          isLocatingUser={isLocatingUser}
          priceSamplesNis={areaPriceSamplesNis}
          externalModalRequest={searchModalTrigger}
          hideTopBar={isHomeLanding}
          onApplyResults={() => setIsHomeLanding(false)}
          onRecentSearchesChange={() =>
            setRecentSearchesVersion((v) => v + 1)
          }
        />

        {isHomeLanding ? (
          <HomeLandingView
            totalDaycaresCount={allDaycares.length}
            isLoadingDaycares={isLoadingDaycares}
            isLocatingUser={isLocatingUser}
            recentSearchesVersion={recentSearchesVersion}
            onOpenSearchModal={() =>
              setSearchModalTrigger({ focus: 'search', nonce: Date.now() })
            }
            onOpenFiltersModal={() =>
              setSearchModalTrigger({ focus: 'filters', nonce: Date.now() })
            }
            onRequestUserLocation={handleRequestUserLocation}
            onSelectQuickLocation={(item) => {
              void handleAutocompleteSelect(item);
            }}
            onEnterMapDirectly={() => {
              setIsHomeLanding(false);
              setMobilePane('map');
            }}
            onOpenReportModal={() =>
              setReportModalState({
                open: true,
                daycare: null,
                withdrawMode: false,
              })
            }
            onRecentSearchesChange={() =>
              setRecentSearchesVersion((v) => v + 1)
            }
          />
        ) : (
          <>
            <div
              className={`split-view-grid view-mode-${mobilePane} mobile-mode-${mobilePane}`}
            >
          {/* חצי ימני ב-RTL: הטבלה הנגישה (ת"י 5568 AA) וכרטיס הגן הנפתח */}
          <DaycareListTable
            items={orderedTableItems}
            isLoading={isLoadingDaycares}
            isPreSorted={true}
            visibilityKey={mobilePane}
            selectedId={selectedId}
            hoveredId={hoveredId}
            cityMedianPriceNis={areaMedianPriceNis}
            sortMode={sortMode}
            onSortModeChange={setSortMode}
            referencePoint={addressPin}
            savedIds={savedIds}
            onToggleSaveId={handleToggleSaveId}
            hasActiveFilters={hasAnyActiveFilter}
            hasPriceOnlyFilter={Boolean(
              filters.hasPriceOnly ||
                filters.priceMin !== null ||
                filters.priceMax !== null
            )}
            activeRadiusMeters={
              addressPin && isRadiusActive ? addressRadiusMeters : null
            }
            onExpandRadius={handleAddressRadiusChange}
            onDisablePriceOnlyFilter={() =>
              setFilters((prev) => ({
                ...prev,
                hasPriceOnly: false,
                priceMin: null,
                priceMax: null,
              }))
            }
            onResetAllFilters={handleResetAllFilters}
            onPrefetchDaycare={prefetchDaycareDetails}
            onSelectId={handleSelectIdFromTable}
            onHoverId={setHoveredId}
            onOpenFullProfile={(daycare) =>
              handleOpenFullProfile(daycare, {
                snapshotList: orderedTableItems,
              })
            }
            onReportForDaycare={(daycare) =>
              setReportModalState({
                open: true,
                daycare,
                withdrawMode: false,
              })
            }
            onFlagErrorForDaycare={(daycare) => setCorrectionDaycare(daycare)}
            onExportExcel={handleExportExcel}
          />

          {/* חצי שמאלי ב-RTL: המפה האינטראקטיבית (Leaflet + Supercluster + Price Pills) */}
          <DaycareMap
            items={filteredItems}
            selectedId={selectedId}
            hoveredId={hoveredId}
            visitedIds={visitedIds}
            savedIds={savedIds}
            onToggleSaveId={handleToggleSaveId}
            isMobileFullMap={mobilePane === 'map'}
            colorMode={colorMode}
            onColorModeChange={setColorMode}
            cityMedianPriceNis={cityMedianPriceNis}
            flyToTarget={flyToTarget}
            addressPin={addressPin}
            areaBoundaryGeoJson={areaBoundaryGeoJson}
            addressRadiusMeters={addressRadiusMeters}
            isRadiusActive={isRadiusActive}
            onToggleRadiusActive={setIsRadiusActive}
            onAddressRadiusChange={handleAddressRadiusChange}
            onViewportBoundsChange={setViewportBounds}
            onClearAddressPin={handleClearAddressPin}
            onRequestUserLocation={handleRequestUserLocation}
            isLocatingUser={isLocatingUser}
            locationNoticeHe={locationNoticeHe}
            onPrefetchDaycare={prefetchDaycareDetails}
            onSelectDaycare={(daycare) => {
              if (daycare) markVisited(daycare.id);
              setSelectedId(daycare ? daycare.id : null);
            }}
            onOpenFullProfile={(daycare) =>
              handleOpenFullProfile(daycare, {
                snapshotList: orderedTableItems,
              })
            }
            onReportPriceForDaycare={(daycare) =>
              setReportModalState({
                open: true,
                daycare,
                withdrawMode: false,
              })
            }
          />
        </div>

        {/* כפתור צף למובייל וטאבלט צר למעבר בין מפה, תצוגה משולבת ורשימה + מונה משותף */}
        <div
          className="mobile-floating-view-toggle"
          role="group"
          aria-label="מעבר בין תצוגת מפה, משולב ורשימה"
        >
          <span
            className="mobile-toggle-total-badge"
            title="מספר המסגרות המוצגות כעת"
          >
            {isLoadingDaycares && tableItems.length === 0
              ? 'טוען...'
              : tableItems.length.toLocaleString()}
          </span>
          <button
            type="button"
            className={`mobile-toggle-pill ${
              mobilePane === 'map' ? 'active' : ''
            }`}
            onClick={() => setMobilePane('map')}
          >
            🗺️ מפה
          </button>
          <button
            type="button"
            className={`mobile-toggle-pill ${
              mobilePane === 'split' ? 'active' : ''
            }`}
            onClick={() => setMobilePane('split')}
          >
            ◫ משולב
          </button>
              <button
                type="button"
                className={`mobile-toggle-pill ${
                  mobilePane === 'list' ? 'active' : ''
                }`}
                onClick={() => setMobilePane('list')}
              >
                📋 רשימה
              </button>
            </div>
          </>
        )}
      </main>

      {/* מודאלי ההורים נטענים מיידית (0ms בלחיצה ראשונה); רק מסך הניהול (Admin) וייצוא האקסל נטענים עצלה */}
      {compareOpen && (
        <DaycareCompareModal
          open={compareOpen}
          daycares={savedDaycareObjects}
          cityMedianPriceNis={areaMedianPriceNis}
          referencePoint={addressPin}
          onClose={() => setCompareOpen(false)}
          onRemoveDaycare={(id) => handleToggleSaveId(id)}
          onOpenFullProfile={handleOpenFullProfile}
        />
      )}

      {profileDaycare && (
        <DaycareProfileModal
          daycare={profileDaycare}
          isSaved={savedSet.has(profileDaycare.id)}
          onToggleSave={() => handleToggleSaveId(profileDaycare.id)}
          hasPrev={profileIndex > 0}
          hasNext={
            profileIndex >= 0 && profileIndex < activeNavList.length - 1
          }
          positionLabel={
            profileIndex >= 0
              ? `${(profileIndex + 1).toLocaleString()} מתוך ${activeNavList.length.toLocaleString()}`
              : null
          }
          onNavigatePrev={
            activeNavList.length > 1
              ? () => navigateProfileBy(-1)
              : undefined
          }
          onNavigateNext={
            activeNavList.length > 1
              ? () => navigateProfileBy(1)
              : undefined
          }
          referencePoint={addressPin}
          onClose={closeProfileModal}
          onOpenReportModal={(daycare, initialWithdrawMode = false) => {
            setReportModalState({
              open: true,
              daycare,
              withdrawMode: initialWithdrawMode,
            });
          }}
          onOpenCorrectionModal={(daycare) => {
            setCorrectionDaycare(daycare);
          }}
        />
      )}

      {reportModalState.open && (
        <ParentReportWizardModal
          open={reportModalState.open}
          initialDaycare={reportModalState.daycare}
          allDaycares={allDaycares}
          initialWithdrawMode={reportModalState.withdrawMode}
          cityMedianPriceNis={cityMedianPriceNis}
          onClose={() =>
            setReportModalState((prev) => ({ ...prev, open: false }))
          }
          onReportSubmitted={handleReportSubmitted}
        />
      )}

      {correctionDaycare && (
        <CorrectionRequestModal
          daycare={correctionDaycare}
          onClose={() => setCorrectionDaycare(null)}
        />
      )}

      {onboardingOpen && (
        <OnboardingModal
          open={onboardingOpen}
          onCloseAndSearch={() => setOnboardingOpen(false)}
        />
      )}

      {parentGuideOpen && (
        <ParentGuideModal
          open={parentGuideOpen}
          onClose={() => setParentGuideOpen(false)}
        />
      )}

      {termsOpen && (
        <TermsAndPrivacyModal
          open={termsOpen}
          onClose={() => setTermsOpen(false)}
        />
      )}

      {apiMcpOpen && (
        <ApiAndMcpModal
          open={apiMcpOpen}
          onClose={() => setApiMcpOpen(false)}
        />
      )}

      {feedbackOpen && (
        <FeedbackModal
          open={feedbackOpen}
          onClose={() => setFeedbackOpen(false)}
        />
      )}

      {adminOpen && (
        <Suspense fallback={null}>
          <AdminDashboardModal
            open={adminOpen}
            onClose={() => {
              setAdminOpen(false);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                url.searchParams.delete('admin');
                window.history.replaceState({}, '', url.toString());
              }
            }}
          />
        </Suspense>
      )}
    </div>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <DearChildWorkspace />
  </ErrorBoundary>
);

export default App;
