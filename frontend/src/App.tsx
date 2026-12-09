import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AppHeader, MapColorMode } from './components/shell/AppHeader';
import { ActiveFilters, FiltersBar } from './components/shell/FiltersBar';
import { DaycareListTable } from './components/shell/DaycareListTable';
import { ErrorBoundary } from './components/shell/ErrorBoundary';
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

const DaycareProfileModal = lazy(() =>
  import('./components/daycare/DaycareProfileModal').then((m) => ({
    default: m.DaycareProfileModal,
  }))
);
const ParentReportWizardModal = lazy(() =>
  import('./components/crowdsourcing/ParentReportWizardModal').then((m) => ({
    default: m.ParentReportWizardModal,
  }))
);
const CorrectionRequestModal = lazy(() =>
  import('./components/crowdsourcing/CorrectionRequestModal').then((m) => ({
    default: m.CorrectionRequestModal,
  }))
);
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
} from './services/api-client';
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
  const [allDaycares, setAllDaycares] = useState<DaycareDetailDto[]>([]);
  const [isLoadingDaycares, setIsLoadingDaycares] = useState<boolean>(true);
  const [colorMode, setColorMode] = useState<MapColorMode>('relative_price');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [flyToTarget, setFlyToTarget] = useState<MapFlyToTarget | null>(null);
  const [addressPin, setAddressPin] = useState<AddressPin | null>(null);
  const [addressRadiusMeters, setAddressRadiusMeters] = useState<number>(1000);
  const [viewportBounds, setViewportBounds] =
    useState<MapViewportBounds | null>(null);

  // תצוגת מובייל וטאבלט צר: ברירת מחדל משולבת (מפה למעלה + רשימה למטה), עם מעבר למפה מלאה או רשימה מלאה
  const [mobilePane, setMobilePane] = useState<'split' | 'list' | 'map'>('split');

  // מודאלים
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const [parentGuideOpen, setParentGuideOpen] = useState<boolean>(false);
  const [termsOpen, setTermsOpen] = useState<boolean>(false);
  const [apiMcpOpen, setApiMcpOpen] = useState<boolean>(false);
  const [feedbackOpen, setFeedbackOpen] = useState<boolean>(false);
  const [adminOpen, setAdminOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('admin') === '1';
  });
  const [profileDaycare, setProfileDaycare] =
    useState<DaycareDetailDto | null>(null);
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

  const [filters, setFilters] = useState<ActiveFilters>({
    searchTerm: '',
    ageGroups: [],
    licensing: [],
    subsidy: [],
    features: [],
    priceMin: null,
    priceMax: null,
    hasPriceOnly: false,
  });

  const activeProfileIdRef = useRef<string | null>(null);

  const closeProfileModal = () => {
    activeProfileIdRef.current = null;
    setProfileDaycare(null);
  };

  // פתיחת כרטיס גן מלא עם טעינת נתוני 5 הבלוקים מה-Backend (כולל הגנה מפני stale fetch)
  const handleOpenFullProfile = async (daycare: DaycareDetailDto) => {
    activeProfileIdRef.current = daycare.id;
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

  // הקלדה בשורת החיפוש (Autocomplete) לא מסננת או מעלימה גנים מהמפה ומהרשימה בזמן ההקלדה — רק בחירה או פילטרים מסננים
  const filteredItems = useMemo(
    () =>
      filterDaycaresClientSide(allDaycares, {
        ...filters,
        searchTerm: '',
      }),
    [allDaycares, filters]
  );

  // סנכרון רשימת המוסדות בצד ימין:
  // 1) כשיש כתובת + רדיוס פעילים — הרדיוס גובר על גבולות המפה (אפשרות א׳)
  // 2) כשאין כתובת — הרשימה מסונכרנת דינמית לגבולות המפה הנראים
  const tableItems = useMemo(() => {
    if (addressPin) {
      return filteredItems.filter(
        (item) =>
          distanceMeters(addressPin.lat, addressPin.lon, item.lat, item.lon) <=
          addressRadiusMeters
      );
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
  }, [filteredItems, addressPin, addressRadiusMeters, viewportBounds]);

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
    if (suggestion.kind === 'daycare') {
      setAddressPin(null);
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
      setFilters((prev) => ({ ...prev, searchTerm: '' }));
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
      return;
    }

    // כתובת מדויקת או רחוב: מפענחים קואורדינטה מדויקת, מציבים סמן בית + רדיוס, ומכוונים את המפה בדיוק להכיל את הרדיוס + שוליים קלים
    setSelectedId(null);
    setFilters((prev) => ({ ...prev, searchTerm: '' }));
    const geocoded = await geocodeFreeAddress(
      suggestion.label_he,
      suggestion.city_code
    );
    const lat = geocoded?.lat ?? suggestion.lat;
    const lon = geocoded?.lon ?? suggestion.lon;
    if (lat !== null && lon !== null) {
      setAddressPin({ label: suggestion.label_he, lat, lon });
      setFlyToTarget({
        lat,
        lon,
        bounds: boundsFromRadius(lat, lon, addressRadiusMeters),
        maxZoom: 17,
      });
      setMobilePane((prev) => (prev === 'list' ? 'split' : prev));
    }
  };

  const handleSearchFreeAddress = async (addressQuery: string) => {
    const geocoded = await geocodeFreeAddress(addressQuery);
    if (geocoded) {
      setSelectedId(null);
      setFilters((prev) => ({ ...prev, searchTerm: '' }));
      setAddressPin({
        label: geocoded.label_he,
        lat: geocoded.lat,
        lon: geocoded.lon,
      });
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
      setMobilePane((prev) => (prev === 'list' ? 'split' : prev));
    }
  };

  const handleAddressRadiusChange = (nextRadiusMeters: number) => {
    setAddressRadiusMeters(nextRadiusMeters);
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
    adminOpen,
  ]);

  // ייצוא תוצאות החיפוש לקובץ Excel מעוצב (.xlsx) בעברית (RTL)
  const handleExportExcel = () => {
    void downloadDaycaresExcel(tableItems);
  };

  return (
    <div className="app-root">
      <AppHeader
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
          onClearAddressFilter={() => {
            setAddressPin(null);
            setSelectedId(null);
          }}
          resultsCount={tableItems.length}
        />

        <div className={`split-view-grid mobile-mode-${mobilePane}`}>
          {/* חצי ימני ב-RTL: הטבלה הנגישה (ת"י 5568 AA) וכרטיס הגן הנפתח */}
          <DaycareListTable
            items={tableItems}
            isLoading={isLoadingDaycares}
            isPreSorted={true}
            selectedId={selectedId}
            hoveredId={hoveredId}
            cityMedianPriceNis={areaMedianPriceNis}
            onSelectId={handleSelectIdFromTable}
            onHoverId={setHoveredId}
            onOpenFullProfile={handleOpenFullProfile}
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
            colorMode={colorMode}
            cityMedianPriceNis={cityMedianPriceNis}
            flyToTarget={flyToTarget}
            addressPin={addressPin}
            addressRadiusMeters={addressRadiusMeters}
            onViewportBoundsChange={setViewportBounds}
            onClearAddressPin={() => setAddressPin(null)}
            onSelectDaycare={(daycare) => setSelectedId(daycare ? daycare.id : null)}
            onOpenFullProfile={handleOpenFullProfile}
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
      </main>

      {/* מודאלים נטענים עצלה (React.lazy) רק בעת פתיחה להקטנת הבאנדל הראשוני */}
      <Suspense fallback={null}>
        {profileDaycare && (
          <DaycareProfileModal
            daycare={profileDaycare}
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
        )}
      </Suspense>
    </div>
  );
};

export const App: React.FC = () => (
  <ErrorBoundary>
    <DearChildWorkspace />
  </ErrorBoundary>
);

export default App;
