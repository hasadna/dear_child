import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DaycareMap } from '../components/map/DaycareMap';

// Mock Leaflet cleanly for jsdom environment
const mockFlyToBounds = vi.fn();
const mockFlyTo = vi.fn();

vi.mock('leaflet', () => {
  const mockLayer = {
    addTo: vi.fn().mockReturnThis(),
    clearLayers: vi.fn(),
    addLayer: vi.fn(),
  };
  const mockMap = {
    on: vi.fn(),
    remove: vi.fn(),
    removeLayer: vi.fn(),
    flyTo: (...args: unknown[]) => mockFlyTo(...args),
    flyToBounds: (...args: unknown[]) => mockFlyToBounds(...args),
    getZoom: () => 13,
    getBounds: () => ({
      getWest: () => 34.5,
      getSouth: () => 31.8,
      getEast: () => 35.0,
      getNorth: () => 32.3,
    }),
  };
  const L = {
    map: vi.fn(() => mockMap),
    control: { zoom: vi.fn(() => ({ addTo: vi.fn() })) },
    tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
    layerGroup: vi.fn(() => mockLayer),
    divIcon: vi.fn(() => ({})),
    marker: vi.fn(() => ({ on: vi.fn() })),
  };
  return { default: L, ...L };
});

describe('DaycareMap — Dynamic Legend, Quick Jump & Google-Maps-Style Layer Switcher', () => {
  it('starts in national view and emits initial viewport bounds for table synchronization', async () => {
    const L = await import('leaflet');
    const mapMock = vi.mocked(L.default.map);
    mapMock.mockClear();
    const onViewportBoundsChange = vi.fn();

    render(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onViewportBoundsChange={onViewportBoundsChange}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    expect(mapMock).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        center: [31.5, 34.95],
        zoom: 8,
      })
    );
    expect(onViewportBoundsChange).toHaveBeenCalledWith({
      north: 32.3,
      south: 31.8,
      east: 35.0,
      west: 34.5,
    });
  });

  it('renders only National View and Tel Aviv quick-jump buttons in exact order and calls flyToBounds', () => {
    render(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    const toolbar = screen.getByRole('toolbar', { name: 'ניווט מהיר במפה' });
    const buttons = toolbar.querySelectorAll('button');
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveTextContent('מבט ארצי');
    expect(buttons[1]).toHaveTextContent('תל אביב-יפו');
    expect(buttons[1]).not.toHaveTextContent('אשכולות');

    fireEvent.click(buttons[0]);
    expect(mockFlyToBounds).toHaveBeenCalled();
  });

  it('updates Map Legend dynamically per colorMode and never displays numeric prices', () => {
    const { rerender } = render(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    // המקרא סגור כברירת מחדל ונפתח/נסגר בלחיצה על כפתור המקרא
    expect(screen.queryByLabelText('מקרא סיכות המפה')).toBeNull();
    const toggleBtn = screen.getByRole('button', {
      name: /פתיחה או סגירה של מקרא המפה/,
    });
    fireEvent.click(toggleBtn);

    const legend = screen.getByLabelText('מקרא סיכות המפה');
    expect(legend).toHaveTextContent('זול / סביב החציון');
    expect(legend).not.toHaveTextContent('₪');

    rerender(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="supervision_status"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );
    expect(screen.getByLabelText('מקרא סיכות המפה')).toHaveTextContent(
      'רישיון בתוקף / סמל מוכר'
    );
    expect(screen.getByLabelText('מקרא סיכות המפה')).not.toHaveTextContent('₪');

    rerender(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="reports_count"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );
    expect(screen.getByLabelText('מקרא סיכות המפה')).toHaveTextContent(
      'קונצנזוס'
    );

    // לחיצה שנייה על כפתור המקרא סוגרת אותו
    fireEvent.click(toggleBtn);
    expect(screen.queryByLabelText('מקרא סיכות המפה')).toBeNull();
    expect(legend).toHaveTextContent('קונצנזוס (3+ דיווחים');
    expect(legend).not.toHaveTextContent('₪');
  });

  it('displays active map name on bottom-left FAB, lists all 5 map types in priority order and switches on click', () => {
    render(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    const fab = screen.getByRole('button', { name: /החלפת סוג מפה/ });
    expect(fab).toHaveTextContent('מפת רחובות');
    expect(fab).not.toHaveTextContent('שכבות');

    // Open map type popover
    fireEvent.click(fab);
    const popover = screen.getByRole('dialog', { name: 'בחירת סוג מפה' });
    expect(popover).toHaveTextContent('סוג מפה');
    expect(popover).not.toHaveTextContent('MapLibre');
    expect(popover).not.toHaveTextContent('Leaflet');

    const optionLabels = Array.from(
      popover.querySelectorAll('.layer-option-label')
    ).map((el) => el.textContent);
    expect(optionLabels).toEqual([
      'מפת רחובות',
      'לוויין',
      'מפה נקייה',
      'מפה בהירה',
      'פני שטח',
    ]);

    // Switch to Satellite ("לוויין")
    fireEvent.click(screen.getByText('לוויין'));
    expect(screen.queryByRole('dialog', { name: 'בחירת סוג מפה' })).not.toBeInTheDocument();
    expect(fab).toHaveTextContent('לוויין');
  });

  it('hides default Leaflet attribution bar and shows active map credit inside compact info button', () => {
    render(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    const infoBtn = screen.getByRole('button', { name: 'מידע וקרדיט מפה' });
    expect(screen.queryByText(/OpenStreetMap/)).not.toBeInTheDocument();

    fireEvent.click(infoBtn);
    expect(screen.getByText(/OpenStreetMap/)).toBeInTheDocument();

    // Switch to Satellite while credit popover is open -> credit updates dynamically to Esri
    fireEvent.click(screen.getByRole('button', { name: /החלפת סוג מפה/ }));
    fireEvent.click(screen.getByText('לוויין'));
    expect(screen.getByText(/Esri/)).toBeInTheDocument();
  });

  it('shows daycare name (plus price when available) on pins instead of + הוסף מחיר, and count-only on no-price clusters', async () => {
    const L = await import('leaflet');
    const divIconMock = vi.mocked(L.default.divIcon);
    divIconMock.mockClear();

    const makeItem = (
      id: string,
      name: string,
      lat: number,
      lon: number,
      price: number | null
    ) => ({
      id,
      name,
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'דיזנגוף 10',
      lat,
      lon,
      target_age_groups: ['1_2'],
      age_group_label_he: '1–2',
      is_subsidized: false,
      license_status: 'licensed',
      license_status_label_he: 'רישיון בתוקף',
      license_icon_code: 'valid' as const,
      ministry_edu_symbol: null,
      labor_Cross_symbol: null,
      operator_name: null,
      phone_official: null,
      has_active_stop_order: false,
      display_mode: (price !== null ? 'single' : 'no_price') as 'single' | 'no_price',
      price_Trust_tier: (price !== null ? 'single_parent_report' : 'no_price') as 'single_parent_report' | 'no_price',
      price_formatted_he: price !== null ? `₪${price.toLocaleString()} לחודש` : 'טרם דווח מחיר',
      price_pill_short_he: price !== null ? `₪${price.toLocaleString()}` : '+ הוסף מחיר',
      trust_badge_he: '',
      headline_price_nis: price,
      min_price_nis: price,
      max_price_nis: price,
      active_reports_count: price !== null ? 1 : 0,
      school_year: 2027,
      activity_hours_summary_he: null,
      yoy_trend_summary_he: null,
      benchmark_neighborhood_summary_he: null,
      regulatory_context_he: '',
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
    });

    // Two items far apart (individual pins) + two nearby items ~120m apart (geographic no-price cluster at zoom 13)
    const items = [
      makeItem('p1', 'גן השמש', 32.08, 34.78, null),
      makeItem('p2', 'גן הירח', 32.2, 34.9, 5600),
      makeItem('c1', 'מעון א', 31.9, 34.8, null),
      makeItem('c2', 'מעון ב', 31.901, 34.801, null),
    ];

    render(
      <DaycareMap
        items={items}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    const htmlOutputs = divIconMock.mock.calls.map(
      (call) => String((call[0] as { html?: string })?.html || '')
    );
    expect(htmlOutputs.some((h) => h.includes('גן השמש') && !h.includes('+ הוסף מחיר'))).toBe(true);
    expect(htmlOutputs.some((h) => h.includes('גן הירח') && h.includes('₪5,600'))).toBe(true);
    expect(htmlOutputs.some((h) => h.includes('2 גנים') && !h.includes('ממתין למחיר'))).toBe(true);

    // Selecting a daycare inside the cluster highlights that cluster with cluster-contains-selected + 📍
    divIconMock.mockClear();
    render(
      <DaycareMap
        items={items}
        selectedId="c1"
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportPriceForDaycare={vi.fn()}
      />
    );
    const selectedClusterHtmls = divIconMock.mock.calls.map(
      (call) => String((call[0] as { html?: string })?.html || '')
    );
    expect(
      selectedClusterHtmls.some(
        (h) => h.includes('cluster-contains-selected') && h.includes('📍')
      )
    ).toBe(true);
  });

  it('opens scrollable co-located picker when clicking a same-location cluster/stack and opens full profile on item click', async () => {
    const L = await import('leaflet');
    const markerMock = vi.mocked(L.default.marker);
    const divIconMock = vi.mocked(L.default.divIcon);
    markerMock.mockClear();
    divIconMock.mockClear();

    const sameSpotItems = [
      {
        id: 'dup-1',
        name: 'גן שושנה',
        city_code: 5000,
        city_name_he: 'תל אביב - יפו',
        address: 'רוטשילד 10, תל אביב - יפו',
        lat: 32.065,
        lon: 34.775,
        target_age_groups: ['3_6'],
        age_group_label_he: 'גילאי 3–6',
        is_subsidized: false,
        license_status: 'licensed',
        license_status_label_he: 'רישיון בתוקף',
        license_icon_code: 'valid' as const,
        ministry_edu_symbol: '111',
        labor_Cross_symbol: null,
        operator_name: null,
        phone_official: null,
        has_active_stop_order: false,
        display_mode: 'no_price' as const,
        price_Trust_tier: 'no_price' as const,
        price_formatted_he: 'טרם דווח מחיר',
        price_pill_short_he: '+ הוסף מחיר',
        trust_badge_he: '',
        headline_price_nis: null,
        min_price_nis: null,
        max_price_nis: null,
        active_reports_count: 0,
        school_year: 2027,
        activity_hours_summary_he: null,
        yoy_trend_summary_he: null,
        benchmark_neighborhood_summary_he: null,
        regulatory_context_he: '',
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
      },
      {
        id: 'dup-2',
        name: 'גן רקפת',
        city_code: 5000,
        city_name_he: 'תל אביב - יפו',
        address: 'רוטשילד 10, תל אביב - יפו',
        // ~20 meters away from dup-1 (32.065, 34.775) — must still merge into one 30m co-located stack pin
        lat: 32.06515,
        lon: 34.7751,
        target_age_groups: ['0_1', '1_2', '2_3'],
        age_group_label_he: 'לידה עד 3',
        is_subsidized: true,
        license_status: 'symbol_recognized',
        license_status_label_he: 'מעון סמל מוכר',
        license_icon_code: 'valid' as const,
        ministry_edu_symbol: '222',
        labor_Cross_symbol: '333',
        operator_name: null,
        phone_official: null,
        has_active_stop_order: false,
        display_mode: 'single' as const,
        price_Trust_tier: 'official_regulated' as const,
        price_formatted_he: '₪2,515 לחודש',
        price_pill_short_he: '₪2,515',
        trust_badge_he: '',
        headline_price_nis: 2515,
        min_price_nis: 2515,
        max_price_nis: 2515,
        active_reports_count: 1,
        school_year: 2027,
        activity_hours_summary_he: null,
        yoy_trend_summary_he: null,
        benchmark_neighborhood_summary_he: null,
        regulatory_context_he: '',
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
      },
    ];

    const onSelectDaycare = vi.fn();
    const onOpenFullProfile = vi.fn();

    render(
      <DaycareMap
        items={sameSpotItems}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={onSelectDaycare}
        onOpenFullProfile={onOpenFullProfile}
        onReportPriceForDaycare={vi.fn()}
      />
    );

    // Renders ONE unified co-located stack pin (consistent at every zoom, never stacked duplicate pins)
    const initialHtmls = divIconMock.mock.calls.map((c) =>
      String((c[0] as { html?: string })?.html || '')
    );
    expect(
      initialHtmls.some(
        (h) => h.includes('co-located-stack-pin') && h.includes('2 מסגרות')
      )
    ).toBe(true);

    // Click the stack marker containing the 2 co-located daycares
    const lastMarkerResult = markerMock.mock.results[markerMock.mock.results.length - 1]?.value as {
      on: ReturnType<typeof vi.fn>;
    };
    const clickCall = lastMarkerResult.on.mock.calls.find(
      (call: unknown[]) => call[0] === 'click'
    );
    expect(clickCall).toBeDefined();
    act(() => {
      (clickCall![1] as () => void)();
    });

    // Scrollable picker dialog opens listing both co-located daycares
    expect(
      screen.getByRole('dialog', { name: '2 מסגרות במיקום זה' })
    ).toBeInTheDocument();
    expect(screen.getByText('גן שושנה')).toBeInTheDocument();
    expect(screen.getByText('גן רקפת')).toBeInTheDocument();

    // Clicking a daycare inside the picker opens its full profile directly
    fireEvent.click(screen.getByText('גן רקפת'));
    expect(onSelectDaycare).toHaveBeenCalledWith(sameSpotItems[1]);
    expect(onOpenFullProfile).toHaveBeenCalledWith(sameSpotItems[1]);

    // Back (popstate) closes the co-located picker cleanly
    fireEvent(window, new PopStateEvent('popstate'));
    expect(
      screen.queryByRole('dialog', { name: '2 מסגרות במיקום זה' })
    ).toBeNull();

    // When a daycare INSIDE the co-located stack is selected, the stack pin highlights consistently with "📍 גן רקפת (+1)"
    divIconMock.mockClear();
    render(
      <DaycareMap
        items={sameSpotItems}
        selectedId="dup-2"
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={onSelectDaycare}
        onOpenFullProfile={onOpenFullProfile}
        onReportPriceForDaycare={vi.fn()}
      />
    );
    const selectedStackHtmls = divIconMock.mock.calls.map((c) =>
      String((c[0] as { html?: string })?.html || '')
    );
    expect(selectedStackHtmls).toHaveLength(1);
    expect(selectedStackHtmls[0]).toContain('co-located-stack-pin');
    expect(selectedStackHtmls[0]).toContain('pill-active-selected');
    expect(selectedStackHtmls[0]).toContain('גן רקפת');
    expect(selectedStackHtmls[0]).toContain('(+1)');

    // Clicking on empty map space clears the selected daycare
    const mapInstance = vi.mocked(L.default.map).mock.results[0]?.value as {
      on: ReturnType<typeof vi.fn>;
    };
    const mapClickCall = mapInstance.on.mock.calls.find(
      (c: unknown[]) => c[0] === 'click'
    );
    expect(mapClickCall).toBeDefined();
    onSelectDaycare.mockClear();
    act(() => {
      (mapClickCall![1] as () => void)();
    });
    expect(onSelectDaycare).toHaveBeenCalledWith(null);
  });
});
