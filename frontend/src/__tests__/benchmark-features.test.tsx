import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DaycareCompareModal } from '../components/daycare/DaycareCompareModal';
import { DaycareProfileModal } from '../components/daycare/DaycareProfileModal';
import { DaycareMap } from '../components/map/DaycareMap';
import { DaycareListTable } from '../components/shell/DaycareListTable';
import { ActiveFilters, FiltersBar } from '../components/shell/FiltersBar';
import { DaycareDetailDto } from '../services/api-client';
import {
  buildSavedListShareUrl,
  clearRecentSearches,
  computeDistanceMeters,
  computePriceHistogramBins,
  formatDistanceAndWalkHe,
  isCodeOnlyDisplayName,
  loadRecentSearches,
  loadSavedDaycareIds,
  parseWorkspaceUrlParams,
  pushRecentSearch,
  serializeWorkspaceUrlParams,
  sortDaycares,
  toggleSavedDaycareId,
} from '../utils/discovery-helpers';

// Mock Leaflet with marker diffing spy support
vi.mock('leaflet', () => {
  const mkLayerGroup = () => {
    const layers = new Set<unknown>();
    return {
      addTo: vi.fn().mockReturnThis(),
      clearLayers: vi.fn(() => layers.clear()),
      addLayer: vi.fn((l: unknown) => layers.add(l)),
      removeLayer: vi.fn((l: unknown) => layers.delete(l)),
      _layers: layers,
    };
  };
  const mockMap = {
    on: vi.fn(),
    off: vi.fn(),
    remove: vi.fn(),
    removeLayer: vi.fn(),
    stop: vi.fn(),
    invalidateSize: vi.fn(),
    fitBounds: vi.fn(),
    flyTo: vi.fn(),
    flyToBounds: vi.fn(),
    setView: vi.fn(),
    getCenter: () => ({ lat: 32.08, lng: 34.78 }),
    getZoom: () => 15,
    getBounds: () => ({
      getWest: () => 34.75,
      getSouth: () => 32.05,
      getEast: () => 34.82,
      getNorth: () => 32.11,
    }),
  };
  const L = {
    map: vi.fn(() => mockMap),
    control: { zoom: vi.fn(() => ({ addTo: vi.fn() })) },
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    layerGroup: vi.fn(() => mkLayerGroup()),
    divIcon: vi.fn((opts: unknown) => opts),
    marker: vi.fn((latlng: unknown, opts: Record<string, unknown>) => {
      const handlers: Record<string, () => void> = {};
      return {
        latlng,
        opts,
        setIcon: vi.fn(function (this: Record<string, unknown>, icon: unknown) {
          this.opts = { ...(this.opts as object), icon };
        }),
        setZIndexOffset: vi.fn(),
        on: vi.fn((evt: string, cb: () => void) => {
          handlers[evt] = cb;
          return undefined;
        }),
        _handlers: handlers,
      };
    }),
    circle: vi.fn(() => ({ addTo: vi.fn() })),
  };
  return { default: L, ...L };
});

function buildItem(overrides: Partial<DaycareDetailDto>): DaycareDetailDto {
  return {
    id: 'dc-1',
    name: 'גן שקד',
    city_code: 5000,
    city_name_he: 'תל אביב - יפו',
    address: 'ארלוזורוב 10, תל אביב - יפו',
    lat: 32.085,
    lon: 34.78,
    target_age_groups: ['1_2'],
    age_group_label_he: '1–2',
    is_subsidized: false,
    license_status: 'active_license',
    license_status_label_he: 'רישיון הפעלה בתוקף',
    license_icon_code: 'valid',
    ministry_edu_symbol: '111111',
    labor_Cross_symbol: null,
    operator_name: 'שקד חינוך בע"מ',
    phone_official: '03-5550001',
    has_active_stop_order: false,
    has_official_sanction: false,
    shelter_status: 'yes',
    cameras_0_3_status: 'yes',
    display_mode: 'median',
    price_Trust_tier: 'community_consensus',
    price_formatted_he: '₪5,200 לחודש',
    price_pill_short_he: '₪5,200',
    trust_badge_he: '✓ 3 דיווחים',
    headline_price_nis: 5200,
    min_price_nis: 5100,
    max_price_nis: 5300,
    active_reports_count: 3,
    school_year: 2027,
    activity_hours_summary_he: '07:30–16:30',
    yoy_trend_summary_he: null,
    benchmark_neighborhood_summary_he: null,
    regulatory_context_he: 'רישיון בתוקף.',
    price_cohorts: [],
    relative_benchmarks: [],
    regulated_benchmark_comparison: {
      regulated_symbol_max_price_nis: 2515,
      annual_gap_11_months_nis: 29535,
      summary_he: '',
    },
    yoy_price_history: [],
    individual_reports: [],
    reliance_disclaimer_he: 'כתב ויתור.',
    ...overrides,
  };
}

describe('Benchmark Improvements (Packages A, B, C & D)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('computes distance/walk badges, smart sorts (demoting code-only names), Zero-PII favorites, histogram bins, and URL state', () => {
    const meters = computeDistanceMeters(32.085, 34.78, 32.088, 34.78);
    expect(meters).toBeGreaterThan(300);
    expect(meters).toBeLessThan(360);
    const distStr = formatDistanceAndWalkHe(350);
    expect(distStr).toContain('350 מ׳');
    expect(distStr).toContain('דקות הליכה');
    expect(distStr).not.toContain('~');
    expect(distStr).not.toContain('דק׳');
    expect(formatDistanceAndWalkHe(40)).toContain('דקת הליכה');

    expect(isCodeOnlyDisplayName('גן ילדים (קוד 21-002)')).toBe(true);
    expect(isCodeOnlyDisplayName('גן 002')).toBe(true);
    expect(isCodeOnlyDisplayName('גן שקד')).toBe(false);

    const codeItem = buildItem({
      id: 'code-1',
      name: 'גן ילדים (קוד 21-002)',
      headline_price_nis: null,
      display_mode: 'no_price',
      active_reports_count: 0,
      lat: 32.0851,
      lon: 34.78,
    });
    const expensiveNear = buildItem({
      id: 'exp-1',
      name: 'תמר',
      headline_price_nis: 6400,
      active_reports_count: 5,
      lat: 32.086,
      lon: 34.78,
    });
    const cheapFar = buildItem({
      id: 'chp-1',
      name: 'אורן',
      headline_price_nis: 4400,
      active_reports_count: 2,
      lat: 32.095,
      lon: 34.78,
    });

    // Default name_asc puts real named daycares ('אורן', 'תמר') ahead of code-only ('גן ילדים (קוד 21-002)')!
    const byName = sortDaycares([codeItem, expensiveNear, cheapFar], 'name_asc');
    expect(byName.map((d) => d.id)).toEqual(['chp-1', 'exp-1', 'code-1']);

    // price_asc puts priced items low->high, unpriced at the end
    const byPriceAsc = sortDaycares(
      [codeItem, expensiveNear, cheapFar],
      'price_asc'
    );
    expect(byPriceAsc.map((d) => d.id)).toEqual(['chp-1', 'exp-1', 'code-1']);

    // distance_asc sorts closest to reference point first
    const byDist = sortDaycares(
      [cheapFar, expensiveNear],
      'distance_asc',
      { lat: 32.085, lon: 34.78 }
    );
    expect(byDist.map((d) => d.id)).toEqual(['exp-1', 'chp-1']);

    // Zero-PII Favorites in localStorage + share URL
    const afterAdd = toggleSavedDaycareId('exp-1');
    expect(afterAdd).toEqual(['exp-1']);
    expect(loadSavedDaycareIds()).toEqual(['exp-1']);
    expect(
      buildSavedListShareUrl('https://dear-child.hasadna.org.il', [
        'exp-1',
        'chp-1',
      ])
    ).toBe('https://dear-child.hasadna.org.il/?saved=exp-1%2Cchp-1');
    expect(toggleSavedDaycareId('exp-1')).toEqual([]);

    // Zero-PII Recent Searches (supports > 5 items with scroll)
    for (let i = 1; i <= 7; i += 1) {
      pushRecentSearch({
        kind: i % 2 === 0 ? 'daycare' : 'city',
        label_he: `חיפוש ${i}`,
        sublabel_he: i % 2 === 0 ? 'גן' : 'יישוב',
        city_code: 5000 + i,
        lat: 32.08,
        lon: 34.78,
      });
    }
    expect(loadRecentSearches()).toHaveLength(7);
    clearRecentSearches();
    expect(loadRecentSearches()).toHaveLength(0);

    // Price Histogram
    const bins = computePriceHistogramBins([2400, 4800, 5100, 5200, 6300], 10);
    expect(bins).toHaveLength(10);
    expect(Math.max(...bins.map((b) => b.heightPct))).toBe(100);

    // URL state round-trip
    const qs = serializeWorkspaceUrlParams({
      filters: {
        searchTerm: '',
        ageGroups: ['1_2'],
        licensing: ['valid'],
        subsidy: [],
        features: ['has_shelter'],
        priceMin: 3000,
        priceMax: 6000,
        hasPriceOnly: true,
      },
      sortMode: 'price_asc',
      savedOnly: true,
      addressPin: { label: 'דיזנגוף 50', lat: 32.078, lon: 34.774 },
      addressRadiusMeters: 1500,
    });
    const parsed = parseWorkspaceUrlParams(`?${qs}`);
    expect(parsed.ageGroups).toEqual(['1_2']);
    expect(parsed.licensing).toEqual(['valid']);
    expect(parsed.features).toEqual(['has_shelter']);
    expect(parsed.priceMin).toBe(3000);
    expect(parsed.priceMax).toBe(6000);
    expect(parsed.hasPriceOnly).toBe(true);
    expect(parsed.sortMode).toBe('price_asc');
    expect(parsed.savedOnly).toBe(true);
    expect(parsed.addressPin?.label).toBe('דיזנגוף 50');
    expect(parsed.addressRadiusMeters).toBe(1500);
  });

  it('renders smart sort, distance & relative price badges, favorite hearts, and zero-results recovery in DaycareListTable', () => {
    const onSortChange = vi.fn();
    const onToggleSave = vi.fn();
    const onExpandRadius = vi.fn();
    const onResetFilters = vi.fn();

    const itemA = buildItem({
      id: 'a',
      name: 'גן ארז',
      headline_price_nis: 4600,
      lat: 32.086,
      lon: 34.78,
    });

    const { rerender } = render(
      <DaycareListTable
        items={[itemA]}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={5400}
        sortMode="distance_asc"
        onSortModeChange={onSortChange}
        referencePoint={{ lat: 32.085, lon: 34.78 }}
        savedIds={['a']}
        onToggleSaveId={onToggleSave}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );

    // Distance badge & relative price context
    expect(screen.getByText(/מ׳/)).toBeInTheDocument();
    expect(screen.getByText(/מתחת לחציון/)).toBeInTheDocument();

    // Favorite heart toggle does not open profile modal
    const favBtn = screen.getByRole('button', { name: /הסרה מהמועדפים/ });
    fireEvent.click(favBtn);
    expect(onToggleSave).toHaveBeenCalledWith('a');

    // In-place column header sort button changes sort mode directly without dropdown
    fireEvent.click(screen.getByRole('button', { name: 'מיון לפי מחיר חודשי' }));
    expect(onSortChange).toHaveBeenCalledWith('price_asc');

    // Zero-results smart recovery buttons (both Expand Radius & Show Unpriced are blue primary)
    rerender(
      <DaycareListTable
        items={[]}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={null}
        hasActiveFilters={true}
        hasPriceOnlyFilter={true}
        activeRadiusMeters={1000}
        onExpandRadius={onExpandRadius}
        onDisablePriceOnlyFilter={vi.fn()}
        onResetAllFilters={onResetFilters}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );
    const expandBtn = screen.getByRole('button', { name: /הרחבת רדיוס ל-2 ק״מ/ });
    expect(expandBtn).toHaveClass('primary');
    fireEvent.click(expandBtn);
    expect(onExpandRadius).toHaveBeenCalledWith(2000);

    const showUnpricedBtn = screen.getByRole('button', {
      name: /הצג גם גנים ללא דיווח מחיר/,
    });
    expect(showUnpricedBtn).toHaveClass('primary');

    fireEvent.click(screen.getByRole('button', { name: /איפוס כל הסינונים/ }));
    expect(onResetFilters).toHaveBeenCalled();
  });

  it('renders DaycareCompareModal side-by-side matrix and DaycareProfileModal Prev/Next (no Street View), Save & Cold-Start CTA', () => {
    const dc1 = buildItem({ id: 'c1', name: 'גן רימון', headline_price_nis: 4900 });
    const dc2 = buildItem({
      id: 'c2',
      name: 'גן תאנה',
      headline_price_nis: null,
      display_mode: 'no_price',
      shelter_status: 'no',
    });

    const onRemoveCompare = vi.fn();
    const onCloseCompare = vi.fn();
    const onOpenProfileFromCompare = vi.fn();
    const { unmount } = render(
      <DaycareCompareModal
        open={true}
        daycares={[dc1, dc2]}
        cityMedianPriceNis={5400}
        referencePoint={{ lat: 32.085, lon: 34.78 }}
        onClose={onCloseCompare}
        onRemoveDaycare={onRemoveCompare}
        onOpenFullProfile={onOpenProfileFromCompare}
      />
    );

    const dialog = screen.getByRole('dialog', { name: /השוואת מסגרות/ });
    expect(dialog).toHaveTextContent('גן רימון');
    expect(dialog).toHaveTextContent('גן תאנה');
    expect(dialog).toHaveTextContent('₪4,900');
    expect(dialog).toHaveTextContent('ממ״ד / מקלט');

    // Clicking a daycare opens its profile on top WITHOUT closing Compare Modal
    fireEvent.click(screen.getByRole('button', { name: 'גן רימון' }));
    expect(onOpenProfileFromCompare).toHaveBeenCalledWith(dc1);
    expect(onCloseCompare).not.toHaveBeenCalled();

    // Nested modal Back (popstate) closes ONLY the topmost DaycareProfileModal first
    const onNavigate = vi.fn();
    const onOpenReport = vi.fn();
    const onToggleSave = vi.fn();
    const onCloseProfile = vi.fn();
    const profileRender = render(
      <DaycareProfileModal
        daycare={dc2}
        isSaved={false}
        onToggleSave={onToggleSave}
        hasPrev={true}
        hasNext={true}
        positionLabel="2 מתוך 8"
        onNavigatePrev={() => onNavigate('prev')}
        onNavigateNext={() => onNavigate('next')}
        referencePoint={{ lat: 32.085, lon: 34.78 }}
        onClose={onCloseProfile}
        onOpenReportModal={onOpenReport}
        onOpenCorrectionModal={vi.fn()}
      />
    );

    // Icon-only Save toggle button (centered SVG heart, no text)
    const saveBtn = screen.getByRole('button', { name: 'שמירה במועדפים' });
    expect(saveBtn.textContent?.trim()).toBe('');
    expect(saveBtn.querySelector('svg')).not.toBeNull();
    fireEvent.click(saveBtn);
    expect(onToggleSave).toHaveBeenCalledTimes(1);

    expect(screen.getByText('2 מתוך 8')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Street View/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /המסגרת הבאה/ }));
    expect(onNavigate).toHaveBeenCalledWith('next');

    // Keyboard ArrowLeft in RTL triggers next daycare
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(onNavigate).toHaveBeenCalledTimes(2);

    // Cold-start CTA inside price banner opens report wizard
    fireEvent.click(
      screen.getByRole('button', { name: /היו הראשונים לדווח מחיר/ })
    );
    expect(onOpenReport).toHaveBeenCalledWith(dc2, false);

    // Mobile Back closes ONLY the topmost profile modal, keeping compare open underneath
    fireEvent(window, new PopStateEvent('popstate'));
    expect(onCloseProfile).toHaveBeenCalledTimes(1);
    expect(onCloseCompare).not.toHaveBeenCalled();
    profileRender.unmount();

    // Second Back closes the compare modal underneath
    fireEvent(window, new PopStateEvent('popstate'));
    expect(onCloseCompare).toHaveBeenCalledTimes(1);
    unmount();
  });

  it('renders Saved/Compare menu, Unified "חיפוש וסינון" modal, Price Histogram, Recent Searches & GPS in FiltersBar', () => {
    pushRecentSearch({
      kind: 'city',
      label_he: 'הרצליה',
      sublabel_he: 'יישוב',
      city_code: 6400,
      lat: 32.16,
      lon: 34.84,
    });
    const onToggleSavedOnly = vi.fn();
    const onOpenCompare = vi.fn();
    const onClearAllSaved = vi.fn();
    const onRequestGps = vi.fn();
    const onFiltersChange = vi.fn();
    const filters: ActiveFilters = {
      searchTerm: '',
      ageGroups: [],
      licensing: [],
      subsidy: [],
      features: [],
    };

    render(
      <FiltersBar
        filters={filters}
        activeTargetLabel="דיזנגוף 50"
        onFiltersChange={onFiltersChange}
        savedCount={3}
        savedOnly={false}
        onToggleSavedOnly={onToggleSavedOnly}
        onOpenCompare={onOpenCompare}
        onClearAllSaved={onClearAllSaved}
        onRequestUserLocation={onRequestGps}
        priceSamplesNis={[2500, 4800, 5100, 5400, 5900, 6500]}
        resultsCount={42}
      />
    );

    // Unified Saved/Compare/Clear-All dropdown next to search capsule
    const savedTrigger = screen.getByRole('button', {
      name: /שמורים והשוואה \(3\)/,
    });
    fireEvent.click(savedTrigger);
    fireEvent.click(
      screen.getByRole('menuitemcheckbox', { name: /הצגת שמורים בלבד/ })
    );
    expect(onToggleSavedOnly).toHaveBeenCalled();

    fireEvent.click(savedTrigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /השוואת מסגרות/ }));
    expect(onOpenCompare).toHaveBeenCalled();

    fireEvent.click(savedTrigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /ניקוי כל השמורים/ }));
    expect(onClearAllSaved).toHaveBeenCalled();

    // Clicking search capsule opens unified "חיפוש וסינון" modal with Recent Searches & GPS
    fireEvent.click(
      screen.getByRole('button', { name: /חיפוש פעיל: דיזנגוף 50/ })
    );
    expect(screen.getByRole('dialog', { name: 'חיפוש וסינון' })).toBeInTheDocument();
    expect(screen.getByText('הרצליה')).toBeInTheDocument();
    expect(screen.getByText('עיר / יישוב')).toBeInTheDocument();
    expect(
      screen.getByLabelText('התפלגות מחירי המסגרות באזור')
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /לתוצאות החיפוש \(42\)/ })
    ).toBeInTheDocument();

    const maxPriceInput = screen.getByLabelText(
      'מחיר מקסימום בשקלים'
    ) as HTMLInputElement;
    fireEvent.change(maxPriceInput, { target: { value: '8000' } });
    expect(onFiltersChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ priceMax: 8000 })
    );

    fireEvent.click(screen.getByText(/גנים בסביבתי/));
    expect(onRequestGps).toHaveBeenCalledTimes(1);
  });

  it('renders Dot+Bubble pins (no quick-jump toolbar), GPS loading indicator, and gesture-first Peek Card on both mobile and desktop', () => {
    const manyItems = Array.from({ length: 110 }, (_, idx) =>
      buildItem({
        id: `m-${idx}`,
        name: `גן ${idx + 1}`,
        lat: 32.055 + (idx % 11) * 0.0045,
        lon: 34.755 + Math.floor(idx / 11) * 0.0055,
        headline_price_nis: idx < 5 ? 5000 + idx * 100 : null,
        display_mode: idx < 5 ? 'single' : 'no_price',
      })
    );

    const onOpenFull = vi.fn();
    const onSelect = vi.fn();
    const onRequestGps = vi.fn();

    render(
      <DaycareMap
        items={manyItems}
        selectedId="m-0"
        hoveredId={null}
        visitedIds={['m-1']}
        savedIds={['m-0']}
        isMobileFullMap={false}
        isLocatingUser={true}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onRequestUserLocation={onRequestGps}
        onSelectDaycare={onSelect}
        onOpenFullProfile={onOpenFull}
      />
    );

    // Quick-jump toolbar removed completely
    expect(screen.queryByRole('toolbar', { name: 'ניווט מהיר במפה' })).toBeNull();

    // Floating GPS button shows loading state when locating
    const gpsBtn = screen.getByRole('button', {
      name: /מאתר מיקום|התמקדות במיקום הנוכחי/,
    });
    expect(gpsBtn).toHaveClass('locating');

    // Gesture-first Peek Card is shown on desktop & mobile without redundant X or "לכרטיס הגן המלא" buttons
    const peekCard = screen.getByRole('region', {
      name: /תצוגה מקדימה של מסגרת/,
    });
    expect(peekCard).toHaveTextContent('גן 1');
    expect(screen.queryByRole('button', { name: /לכרטיס הגן המלא/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /סגירת תצוגה מקדימה/ })).toBeNull();

    // Clicking the Peek Card itself opens the full daycare card!
    fireEvent.click(peekCard);
    expect(onOpenFull).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'm-0' })
    );
  });

  it('DaycareProfileModal renders official regulated benchmark for symbol_regulated, municipal_kindergarten, and private_reference', () => {
    const symbolDaycare: DaycareDetailDto = buildItem({
      id: 'sym-1',
      name: 'מעון ויצו דוגמה',
      headline_price_nis: null,
      display_mode: 'no_price',
      is_subsidized: true,
      regulated_benchmark: {
        school_year: 2027,
        school_year_label: 'תשפ"ז (2026–2027)',
        kind: 'symbol_regulated',
        title_he: 'תעריף מפוקח רשמי (תשפ"ז, לפני סבסוד)',
        subtitle_he: 'תעריף מלא בצו במעון מלכ"ר (דרגה 12).',
        source_url: 'https://www.gov.il/he/departments/guides/tuition-daycare',
        source_label_he: 'טבלאות שכר הלימוד והסימולטור — משרד העבודה',
        symbol_tiers: [
          { age_group: '0_1', label_he: 'תינוקות (עד 15 חוד׳)', monthly_max_nis: 3701 },
          { age_group: '1_2', label_he: 'פעוטות (15–24 חוד׳)', monthly_max_nis: 2866 },
          { age_group: '2_3', label_he: 'בוגרים (24–36 חוד׳)', monthly_max_nis: 2511 },
        ],
      },
    });

    const { rerender } = render(
      <DaycareProfileModal
        daycare={symbolDaycare}
        onClose={vi.fn()}
        onOpenReportModal={vi.fn()}
        onOpenCorrectionModal={vi.fn()}
      />
    );
    expect(screen.getByText(/תעריף מפוקח רשמי/)).toBeInTheDocument();
    expect(screen.getByText('₪3,701')).toBeInTheDocument();
    expect(screen.getByText('₪2,866')).toBeInTheDocument();
    expect(screen.getByText('₪2,511')).toBeInTheDocument();

    const municipalDaycare: DaycareDetailDto = buildItem({
      id: 'mun-1',
      name: 'גן עירייה שקד',
      headline_price_nis: null,
      display_mode: 'no_price',
      regulated_benchmark: {
        school_year: 2027,
        school_year_label: 'תשפ"ז (2026–2027)',
        kind: 'municipal_kindergarten',
        title_he: 'תעריף רשמי לגן עירייה (תשפ"ז)',
        subtitle_he: 'המחיר בפועל עשוי לכלול תשלומי הורים מאושרים.',
        source_url: 'https://parents.education.gov.il/prhnet/gov-education/afterschool-program',
        source_label_he: 'מתווה ניצנים ותשלומי הורים — משרד החינוך',
        municipal_info: {
          morning_label_he: 'בוקר (07:30–14:00): חינם (חוק חינוך חינם מגיל 3)',
          tzaharon_label_he: 'צהרון עירוני (אשכול 8)',
          tzaharon_range_he: 'עד כ-935 ₪ לחודש (תקרת פיקוח, ללא סבסוד ניצנים)',
          socio_cluster: 8,
        },
      },
    });

    rerender(
      <DaycareProfileModal
        daycare={municipalDaycare}
        onClose={vi.fn()}
        onOpenReportModal={vi.fn()}
        onOpenCorrectionModal={vi.fn()}
      />
    );
    expect(screen.getByText(/בוקר \(07:30–14:00\): חינם/)).toBeInTheDocument();
    expect(screen.getByText(/עד כ-935 ₪ לחודש/)).toBeInTheDocument();

    const privateDaycare: DaycareDetailDto = buildItem({
      id: 'priv-1',
      name: 'גן פרטי חמוד',
      headline_price_nis: 4866,
      display_mode: 'single',
      regulated_benchmark: {
        school_year: 2027,
        school_year_label: 'תשפ"ז (2026–2027)',
        kind: 'private_reference',
        title_he: 'השוואה לתעריף מעון סמל מפוקח',
        subtitle_he: 'מול תעריף מלא (דרגה 12, מלכ"ר)',
        source_url: 'https://www.gov.il/he/departments/guides/tuition-daycare',
        source_label_he: 'צו שכר לימוד במעונות יום — משרד העבודה',
        private_gap: {
          matched_age_group: '1_2',
          matched_age_label_he: 'פעוטות (1–2)',
          regulated_monthly_nis: 2866,
          monthly_diff_nis: 2000,
          annual_diff_nis: 24000,
        },
      },
    });

    rerender(
      <DaycareProfileModal
        daycare={privateDaycare}
        onClose={vi.fn()}
        onOpenReportModal={vi.fn()}
        onOpenCorrectionModal={vi.fn()}
      />
    );
    expect(screen.getByText(/פער מול מעון סמל מפוקח/)).toBeInTheDocument();
    expect(screen.getByText('+₪2,000')).toBeInTheDocument();
    expect(screen.getByText('+₪24,000')).toBeInTheDocument();
  });
});
