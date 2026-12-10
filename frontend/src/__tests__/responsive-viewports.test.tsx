import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CorrectionRequestModal } from '../components/crowdsourcing/CorrectionRequestModal';
import { ParentReportWizardModal } from '../components/crowdsourcing/ParentReportWizardModal';
import { DaycareCompareModal } from '../components/daycare/DaycareCompareModal';
import { DaycareProfileModal } from '../components/daycare/DaycareProfileModal';
import { DaycareMap } from '../components/map/DaycareMap';
import { DaycareListTable } from '../components/shell/DaycareListTable';
import { ActiveFilters, FiltersBar } from '../components/shell/FiltersBar';
import { LegacyInlineDaycareCard } from '../components/shell/LegacyInlineDaycareCard';
import {
  DaycareDetailDto,
  formatDaycareDisplayName,
} from '../services/api-client';

vi.mock('leaflet', () => {
  const fitBoundsMock = vi.fn();
  const setViewMock = vi.fn();
  const stopMock = vi.fn();
  const invalidateSizeMock = vi.fn();
  const addToMock = vi.fn().mockReturnThis();
  const clearLayersMock = vi.fn();
  const removeMock = vi.fn();

  const mapInstance = {
    fitBounds: fitBoundsMock,
    flyToBounds: fitBoundsMock,
    flyTo: setViewMock,
    setView: setViewMock,
    stop: stopMock,
    invalidateSize: invalidateSizeMock,
    getZoom: vi.fn(() => 8),
    getBounds: vi.fn(() => ({
      getNorth: () => 33.3,
      getSouth: () => 29.5,
      getEast: () => 35.9,
      getWest: () => 34.2,
    })),
    on: vi.fn(),
    off: vi.fn(),
    remove: removeMock,
    hasLayer: vi.fn(() => false),
    removeLayer: vi.fn(),
  };

  return {
    default: {
      map: vi.fn(() => mapInstance),
      tileLayer: vi.fn(() => ({ addTo: addToMock })),
      layerGroup: vi.fn(() => ({
        addTo: addToMock,
        addLayer: vi.fn(),
        clearLayers: clearLayersMock,
      })),
      control: { zoom: vi.fn(() => ({ addTo: addToMock })) },
      divIcon: vi.fn((opts: unknown) => opts),
      marker: vi.fn(() => ({
        addTo: addToMock,
        on: vi.fn().mockReturnThis(),
        bindTooltip: vi.fn().mockReturnThis(),
      })),
      circle: vi.fn(() => ({ addTo: addToMock })),
      latLngBounds: vi.fn((a: unknown, b: unknown) => [a, b]),
    },
  };
});

const VIEWPORT_MATRIX = [
  // טלפונים (קטנים, בינוניים וגדולים)
  { category: 'phone', name: 'Galaxy S24', width: 360, height: 780 },
  { category: 'phone', name: 'iPhone SE', width: 375, height: 667 },
  { category: 'phone', name: 'iPhone 14/15', width: 390, height: 844 },
  { category: 'phone', name: 'Galaxy S24 Ultra', width: 412, height: 915 },
  { category: 'phone', name: 'iPhone 15 Pro Max', width: 430, height: 932 },
  // טאבלטים
  { category: 'tablet', name: 'iPad Mini', width: 768, height: 1024 },
  { category: 'tablet', name: 'iPad Air', width: 820, height: 1180 },
  { category: 'tablet', name: 'iPad Pro 12.9"', width: 1024, height: 1366 },
  // לפטופים ומסכי מחשב
  { category: 'desktop', name: 'Laptop Small', width: 1280, height: 800 },
  { category: 'desktop', name: 'Laptop Standard', width: 1366, height: 768 },
  { category: 'desktop', name: 'Desktop Full HD', width: 1920, height: 1080 },
] as const;

function setViewportSize(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    writable: true,
    configurable: true,
    value: height,
  });
  window.dispatchEvent(new Event('resize'));
}

function makeMockDaycare(i: number): DaycareDetailDto {
  return {
    id: `dc-${i}`,
    name: i === 0 ? 'גן שקד' : `גן דוגמה ${i}`,
    city_code: i % 2 === 0 ? 5000 : 4000,
    city_name_he: i % 2 === 0 ? 'תל אביב - יפו' : 'חיפה',
    address: `רחוב הרצל ${i + 1}`,
    lat: 32.08,
    lon: 34.78,
    target_age_groups: ['1_2'],
    age_group_label_he: '1–2',
    is_subsidized: false,
    license_status: 'licensed',
    license_status_label_he: 'רישיון בתוקף',
    license_icon_code: 'valid',
    ministry_edu_symbol: String(100000 + i),
    labor_Cross_symbol: null,
    operator_name: null,
    phone_official: null,
    has_active_stop_order: false,
    has_official_sanction: false,
    official_sanction_date: null,
    official_sanction_text: null,
    shelter_status: 'yes',
    cameras_0_3_status: 'unknown',
    has_phone: false,
    includes_friday: true,
    includes_nutrition: true,
    official_last_checked_at: '2026-12-09',
    external_sources: [],
    display_mode: 'no_price',
    price_Trust_tier: 'no_price',
    price_formatted_he: 'טרם דווח מחיר',
    price_pill_short_he: 'טרם דווח',
    trust_badge_he: 'טרם דווח',
    headline_price_nis: null,
    min_price_nis: null,
    max_price_nis: null,
    active_reports_count: 0,
    school_year: 2027,
    activity_hours_summary_he: null,
    yoy_trend_summary_he: null,
    benchmark_neighborhood_summary_he: null,
    regulatory_context_he: 'רשמי',
    price_cohorts: [],
    relative_benchmarks: [],
    regulated_benchmark_comparison: {
      regulated_symbol_max_price_nis: 2515,
      annual_gap_11_months_nis: null,
      summary_he: '',
    },
    yoy_price_history: [],
    individual_reports: [],
    reliance_disclaimer_he: '',
  };
}

describe('Responsive Multi-Viewport Matrix, Numeric Code Names & Modal Back Handling', () => {
  afterEach(() => {
    setViewportSize(1280, 800);
  });

  it('formats numeric-code official daycare names cleanly without inventing names', () => {
    expect(formatDaycareDisplayName('200-13')).toBe('גן ילדים (קוד 200-13)');
    expect(formatDaycareDisplayName('21-002')).toBe('גן ילדים (קוד 21-002)');
    expect(formatDaycareDisplayName('גן שקד')).toBe('גן שקד');
    expect(formatDaycareDisplayName('   ')).toBe('מסגרת חינוך');
  });

  it.each(VIEWPORT_MATRIX)(
    'renders DaycareMap cleanly at $category $name ($width×$height) with collapsed legend toggle and Back dismissal',
    ({ width, height }) => {
      setViewportSize(width, height);

      render(
        <DaycareMap
          items={[makeMockDaycare(0)]}
          selectedId={null}
          hoveredId={null}
          colorMode="relative_price"
          cityMedianPriceNis={4200}
          flyToTarget={null}
          onSelectDaycare={vi.fn()}
          onOpenFullProfile={vi.fn()}
          onReportPriceForDaycare={vi.fn()}
        />
      );

      // מקרא סגור כברירת מחדל בכל הרזולוציות
      expect(screen.queryByLabelText('מקרא סיכות המפה')).toBeNull();
      const legendBtn = screen.getByRole('button', {
        name: /פתיחה או סגירה של מקרא המפה/,
      });
      fireEvent.click(legendBtn);
      expect(screen.getByLabelText('מקרא סיכות המפה')).toBeInTheDocument();

      // כפתור Back בדפדפן/טלפון (popstate) סוגר את המקרא במקום לצאת מהאתר
      window.history.replaceState({}, '');
      fireEvent(window, new PopStateEvent('popstate'));
      expect(screen.queryByLabelText('מקרא סיכות המפה')).toBeNull();
    }
  );

  it('caps ParentReportWizardModal picker DOM at 50 items, supports multi-word filtering, and opens cleanly from closed state', () => {
    setViewportSize(360, 780);
    const manyDaycares = Array.from({ length: 150 }, (_, i) => makeMockDaycare(i));
    const onClose = vi.fn();

    // בודק במפורש מעבר open: false -> true למניעת React #310 hook-order crash
    const { rerender, container } = render(
      <ParentReportWizardModal
        open={false}
        initialDaycare={null}
        allDaycares={manyDaycares}
        cityMedianPriceNis={4200}
        onClose={onClose}
        onReportSubmitted={vi.fn()}
      />
    );
    expect(container.firstChild).toBeNull();

    rerender(
      <ParentReportWizardModal
        open={true}
        initialDaycare={null}
        allDaycares={manyDaycares}
        cityMedianPriceNis={4200}
        onClose={onClose}
        onReportSubmitted={vi.fn()}
      />
    );

    const renderedItems = container.querySelectorAll('.daycare-picker-item');
    expect(renderedItems.length).toBe(50);
    expect(screen.getByText(/מוצגות 50 מסגרות מתוך 150/)).toBeInTheDocument();

    // חיפוש רב-מילולי (שם + עיר) ללא פסיקים
    const searchInput = screen.getByPlaceholderText(/הקלידו שם גן/);
    fireEvent.change(searchInput, { target: { value: 'שקד תל' } });
    expect(container.querySelectorAll('.daycare-picker-item').length).toBe(1);
    expect(screen.getByText('גן שקד')).toBeInTheDocument();

    // לחיצה על Back סוגרת את האשף
    window.history.replaceState({}, '');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('suppresses degenerate 0x0 viewport bounds so hidden mobile map never empties the list', async () => {
    const L = (await import('leaflet')).default;
    const mockMap = (L.map as unknown as () => { getBounds: ReturnType<typeof vi.fn> })();
    const prevImpl = mockMap.getBounds.getMockImplementation();
    mockMap.getBounds.mockImplementation(() => ({
      getNorth: () => 31.5,
      getSouth: () => 31.5,
      getEast: () => 34.95,
      getWest: () => 34.95,
    }));
    const onBounds = vi.fn();
    setViewportSize(360, 780);
    render(
      <DaycareMap
        items={[makeMockDaycare(0)]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={4200}
        flyToTarget={null}
        onViewportBoundsChange={onBounds}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );
    expect(onBounds).not.toHaveBeenCalled();
    if (prevImpl) {
      mockMap.getBounds.mockImplementation(prevImpl);
    }
  });

  it('opens mobile Filters Bottom Sheet on Galaxy S24 (360×780), applies filters, displays separate address row, and closes on Back', () => {
    setViewportSize(360, 780);
    const onFiltersChange = vi.fn();
    const initialFilters: ActiveFilters = {
      searchTerm: '',
      ageGroups: [],
      licensing: [],
      subsidy: [],
      features: [],
      priceMin: null,
      priceMax: null,
      hasPriceOnly: false,
    };

    render(
      <FiltersBar
        filters={initialFilters}
        colorMode="relative_price"
        onColorModeChange={vi.fn()}
        onFiltersChange={onFiltersChange}
        addressFilter={{
          label: 'צורן, שמשית',
          radiusMeters: 1000,
          nearbyCount: 12,
        }}
        onAddressRadiusChange={vi.fn()}
        onClearAddressFilter={vi.fn()}
        resultsCount={12}
      />
    );

    // שורת כתובת נפרדת גלויה עם הרדיוס
    expect(screen.getByLabelText('כתובת ורדיוס נבחרים')).toHaveTextContent(
      'צורן, שמשית'
    );
    expect(screen.getByLabelText('כתובת ורדיוס נבחרים')).toHaveTextContent(
      '1 ק״מ'
    );

    // פתיחת Bottom Sheet של הסינון
    const openSheetBtn = screen.getByRole('button', {
      name: 'פתיחת חלונית סינון מסגרות',
    });
    fireEvent.click(openSheetBtn);

    const sheet = screen.getByRole('dialog', { name: 'סינון מסגרות' });
    expect(sheet).toBeInTheDocument();
    expect(sheet).toHaveTextContent('הצג 12 מסגרות');

    // בחירת אופציה בתוך ה-Bottom Sheet + בדיקת שדות מחיר מספריים במובייל
    fireEvent.click(screen.getByRole('button', { name: /תינוקות/ }));
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ ageGroups: ['0_1'] })
    );

    const minInput = screen.getByLabelText('מחיר מינימום בשקלים במובייל');
    const maxInput = screen.getByLabelText('מחיר מקסימום בשקלים במובייל');
    fireEvent.change(minInput, { target: { value: '2500' } });
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ priceMin: 2500 })
    );
    fireEvent.change(maxInput, { target: { value: '6000' } });
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ priceMax: 6000 })
    );

    // סגירה באמצעות Back (popstate)
    window.history.replaceState({}, '');
    fireEvent(window, new PopStateEvent('popstate'));
    expect(screen.queryByRole('dialog', { name: 'סינון מסגרות' })).toBeNull();
  });

  it('hides pagination on mobile (360×780) and renders initial 50-item batch for smooth infinite scroll', () => {
    setViewportSize(360, 780);
    const manyDaycares = Array.from({ length: 150 }, (_, i) => makeMockDaycare(i));
    const { container } = render(
      <DaycareListTable
        items={manyDaycares}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={4300}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );
    expect(screen.queryByRole('navigation', { name: 'דפדוף ברשימת המסגרות' })).toBeNull();
    expect(container.querySelectorAll('tr.item-row').length).toBe(50);
    expect(screen.getByText(/חציון: ₪4,300/)).toBeInTheDocument();
  });

  it('keeps active filter chips compact on mobile with expand/collapse toggle', () => {
    setViewportSize(360, 780);
    const activeFilters: ActiveFilters = {
      searchTerm: '',
      ageGroups: ['0_1', '1_2'],
      licensing: ['licensed'],
      subsidy: [],
      features: [],
      priceMin: null,
      priceMax: null,
      hasPriceOnly: false,
    };

    render(
      <FiltersBar
        filters={activeFilters}
        colorMode="relative_price"
        onColorModeChange={vi.fn()}
        onFiltersChange={vi.fn()}
      />
    );

    const chipsRow = screen.getByLabelText('סינונים פעילים');
    expect(chipsRow.className).not.toContain('mobile-expanded');

    const expandBtn = screen.getByRole('button', {
      name: 'הרחבת כל הסינונים הפעילים',
    });
    fireEvent.click(expandBtn);
    expect(chipsRow.className).toContain('mobile-expanded');

    fireEvent.click(
      screen.getByRole('button', {
        name: 'כיווץ רשימת הסינונים הפעילים לשורה אחת',
      })
    );
    expect(chipsRow.className).not.toContain('mobile-expanded');
  });

  it('supports nested Back navigation (Profile -> Report/Correction -> Back returns to Profile -> Back closes Profile) on mobile and desktop', () => {
    const sample = makeMockDaycare(1);

    const NestedHarness: React.FC = () => {
      const [profileOpen, setProfileOpen] = useState(true);
      const [reportOpen, setReportOpen] = useState(false);
      const [corrOpen, setCorrOpen] = useState(false);

      return (
        <>
          <DaycareProfileModal
            daycare={profileOpen ? sample : null}
            onClose={() => setProfileOpen(false)}
            onOpenReportModal={() => setReportOpen(true)}
            onOpenCorrectionModal={() => setCorrOpen(true)}
          />
          <ParentReportWizardModal
            open={reportOpen}
            initialDaycare={sample}
            allDaycares={[sample]}
            cityMedianPriceNis={5000}
            onClose={() => setReportOpen(false)}
            onReportSubmitted={vi.fn()}
          />
          <CorrectionRequestModal
            daycare={corrOpen ? sample : null}
            onClose={() => setCorrOpen(false)}
          />
        </>
      );
    };

    for (const [w, h] of [
      [360, 780],
      [768, 1024],
      [1440, 900],
    ]) {
      setViewportSize(w, h);
      const { unmount } = render(<NestedHarness />);

      // Profile sticky footer actions are visible
      expect(
        screen.getByRole('heading', { name: 'גן דוגמה 1' })
      ).toBeInTheDocument();
      const reportBtn = screen.getByRole('button', { name: /\+ דווחו \/ עדכנו מחיר/ });
      expect(reportBtn).toBeInTheDocument();

      // Open Report modal ON TOP of Profile
      fireEvent.click(reportBtn);
      expect(screen.getByLabelText('סגירת טופס דיווח')).toBeInTheDocument();
      expect(
        screen.getByRole('heading', { name: 'גן דוגמה 1' })
      ).toBeInTheDocument();

      // 1st Back press closes ONLY Report modal — returns directly to Profile!
      fireEvent(window, new PopStateEvent('popstate'));
      expect(screen.queryByLabelText('סגירת טופס דיווח')).toBeNull();
      expect(
        screen.getByRole('heading', { name: 'גן דוגמה 1' })
      ).toBeInTheDocument();

      // Open Correction modal ON TOP of Profile, close via X, then 1 Back closes Profile
      fireEvent.click(screen.getByRole('button', { name: /מצאתם טעות/ }));
      expect(screen.getByLabelText('סגירת דיווח על טעות')).toBeInTheDocument();
      fireEvent.click(screen.getByLabelText('סגירת דיווח על טעות'));
      expect(screen.queryByLabelText('סגירת דיווח על טעות')).toBeNull();
      expect(
        screen.getByRole('heading', { name: 'גן דוגמה 1' })
      ).toBeInTheDocument();

      // 1 Back press closes Profile cleanly (no double-Back needed!)
      fireEvent(window, new PopStateEvent('popstate'));
      expect(screen.queryByRole('heading', { name: 'גן דוגמה 1' })).toBeNull();

      unmount();
    }
  });

  it('keeps LegacyInlineDaycareCard preserved and functional in the repository', () => {
    const sample = makeMockDaycare(2);
    const onOpenFullProfile = vi.fn();
    render(
      <table>
        <tbody>
          <LegacyInlineDaycareCard
            item={sample}
            sharedId={null}
            onOpenFullProfile={onOpenFullProfile}
            onReportForDaycare={vi.fn()}
            onFlagErrorForDaycare={vi.fn()}
            onShareRow={vi.fn()}
          />
        </tbody>
      </table>
    );
    fireEvent.click(screen.getByRole('button', { name: /כרטיס גן מלא/ }));
    expect(onOpenFullProfile).toHaveBeenCalledWith(sample);
  });

  it.each(VIEWPORT_MATRIX)(
    'renders Compare matrix, Smart Sort, Favorites, Distance & Mobile Peek Card cleanly at $category $name ($width×$height)',
    ({ width, height, category }) => {
      setViewportSize(width, height);
      const dcA = { ...makeMockDaycare(0), headline_price_nis: 4800, display_mode: 'single' as const };
      const dcB = { ...makeMockDaycare(1), headline_price_nis: 5700, display_mode: 'single' as const };
      const isPhone = category === 'phone';

      const { unmount } = render(
        <>
          <FiltersBar
            filters={{
              searchTerm: '',
              ageGroups: [],
              licensing: [],
              subsidy: [],
              features: [],
            }}
            colorMode="relative_price"
            onColorModeChange={vi.fn()}
            onFiltersChange={vi.fn()}
            savedCount={2}
            savedOnly={false}
            onToggleSavedOnly={vi.fn()}
            onOpenCompare={vi.fn()}
            onRequestUserLocation={vi.fn()}
            priceSamplesNis={[4800, 5700]}
            resultsCount={2}
          />
          <DaycareListTable
            items={[dcA, dcB]}
            selectedId={dcA.id}
            hoveredId={null}
            cityMedianPriceNis={5200}
            sortMode="distance_asc"
            onSortModeChange={vi.fn()}
            referencePoint={{ lat: 32.081, lon: 34.781 }}
            savedIds={[dcA.id, dcB.id]}
            onToggleSaveId={vi.fn()}
            onSelectId={vi.fn()}
            onHoverId={vi.fn()}
            onOpenFullProfile={vi.fn()}
            onReportForDaycare={vi.fn()}
            onFlagErrorForDaycare={vi.fn()}
            onExportExcel={vi.fn()}
          />
          <DaycareMap
            items={[dcA, dcB]}
            selectedId={dcA.id}
            hoveredId={null}
            savedIds={[dcA.id]}
            visitedIds={[dcB.id]}
            isMobileFullMap={isPhone}
            colorMode="relative_price"
            cityMedianPriceNis={5200}
            flyToTarget={null}
            onRequestUserLocation={vi.fn()}
            onSelectDaycare={vi.fn()}
            onOpenFullProfile={vi.fn()}
            onReportPriceForDaycare={vi.fn()}
          />
          <DaycareCompareModal
            open={true}
            daycares={[dcA, dcB]}
            cityMedianPriceNis={5200}
            referencePoint={{ lat: 32.081, lon: 34.781 }}
            onClose={vi.fn()}
            onRemoveDaycare={vi.fn()}
            onOpenFullProfile={vi.fn()}
          />
        </>
      );

      expect(screen.getByLabelText('מיון רשימת המסגרות')).toBeInTheDocument();
      expect(
        screen.getByRole('dialog', { name: /השוואת מסגרות/ })
      ).toBeInTheDocument();
      if (isPhone) {
        expect(
          screen.getByRole('region', { name: /תצוגה מקדימה של מסגרת/ })
        ).toBeInTheDocument();
      } else {
        expect(
          screen.queryByRole('region', { name: /תצוגה מקדימה של מסגרת/ })
        ).toBeNull();
      }

      unmount();
    }
  );
});
