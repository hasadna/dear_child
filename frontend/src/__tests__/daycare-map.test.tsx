import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  DaycareMap,
  metersToRadiusSliderPos,
  radiusSliderPosToMeters,
} from '../components/map/DaycareMap';

// Mock Leaflet cleanly for jsdom environment
const mockFlyToBounds = vi.fn();
const mockFlyTo = vi.fn();
const mockGeoJson = vi.fn((..._args: unknown[]) => ({ addTo: vi.fn() }));
let mockCurrentZoom = 13;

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
    getZoom: () => mockCurrentZoom,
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
    divIcon: vi.fn((opts: unknown) => opts),
    marker: vi.fn(() => ({ on: vi.fn(), addTo: vi.fn() })),
    circle: vi.fn(() => ({ addTo: vi.fn() })),
    geoJSON: (...args: unknown[]) => mockGeoJson(...args),
  };
  return { default: L, ...L };
});

describe('DaycareMap — Decluttered Controls, Dot+Bubble Pins, Numeric Clusters, Radius Sheet & Boundaries', () => {
  it('starts in national view with zero quick-jump clutter and emits initial viewport bounds', async () => {
    mockCurrentZoom = 13;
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

    // כפתורי "מבט ארצי" ו"תל אביב-יפו" הוסרו לחלוטין מהמפה להורדת עומס
    expect(screen.queryByRole('toolbar', { name: 'ניווט מהיר במפה' })).toBeNull();
    expect(screen.queryByText(/מבט ארצי/)).toBeNull();
    expect(screen.queryByText(/תל אביב-יפו/)).toBeNull();
  });

  it('renders icon-only Legend toggle (without the word "מקרא") and unifies Color Mode switching inside it', () => {
    const onColorModeChange = vi.fn();
    const { rerender } = render(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        onColorModeChange={onColorModeChange}
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
      />
    );

    expect(screen.queryByLabelText('מקרא וצביעת סיכות המפה')).toBeNull();
    const toggleBtn = screen.getByRole('button', {
      name: /פתיחה או סגירה של מקרא וצביעת המפה/,
    });
    // המילה "מקרא" הוסרה מהכפתור הצף — נשארו רק הנקודות הצבעוניות
    expect(toggleBtn.textContent?.trim()).toBe('');

    fireEvent.click(toggleBtn);

    const legend = screen.getByLabelText('מקרא וצביעת סיכות המפה');
    expect(legend).toHaveTextContent('זול / סביב החציון');
    expect(legend).not.toHaveTextContent('₪');

    // החלפת צביעה מתוך חלונית המקרא המאוחדת
    fireEvent.click(screen.getByRole('radio', { name: 'רישוי ופיקוח' }));
    expect(onColorModeChange).toHaveBeenCalledWith('supervision_status');

    rerender(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="supervision_status"
        onColorModeChange={onColorModeChange}
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
      />
    );
    expect(screen.getByLabelText('מקרא וצביעת סיכות המפה')).toHaveTextContent(
      'רישיון בתוקף / סמל מוכר'
    );

    fireEvent.click(toggleBtn);
    expect(screen.queryByLabelText('מקרא וצביעת סיכות המפה')).toBeNull();
  });

  it('defaults to Quiet Map ("מפה שקטה" / OSM HOT) first in the list, lists all 5 map layers without "מפה בהירה", omits zoom +/- buttons, and updates bottom-right attribution', async () => {
    const L = await import('leaflet');
    const zoomMock = vi.mocked(L.default.control.zoom);
    zoomMock.mockClear();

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
      />
    );

    expect(zoomMock).not.toHaveBeenCalled();

    const fab = screen.getByRole('button', { name: /החלפת סוג מפה/ });
    expect(fab).toHaveTextContent('מפה שקטה');

    fireEvent.click(fab);
    const popover = screen.getByRole('dialog', { name: 'בחירת סוג מפה' });
    const optionLabels = Array.from(
      popover.querySelectorAll('.layer-option-label')
    ).map((el) => el.textContent);
    expect(optionLabels).toEqual([
      'מפה שקטה',
      'מפת רחובות',
      'מפה נקייה',
      'לוויין',
      'פני שטח',
    ]);

    const infoBtn = screen.getByRole('button', { name: 'מידע וקרדיט מפה' });
    fireEvent.click(infoBtn);
    expect(screen.getByText(/HOT/)).toBeInTheDocument();

    // Switch to Satellite ("לוויין") -> credit updates dynamically to Esri
    fireEvent.click(screen.getByText('לוויין'));
    expect(fab).toHaveTextContent('לוויין');
    expect(screen.getByText(/Esri/)).toBeInTheDocument();
  });

  it('aligns piecewise-linear radius slider positions 1:1 from 0 to 5 km (0, 0.5, 1, 1.5, 2, 5 km)', () => {
    expect(metersToRadiusSliderPos(0)).toBe(0);
    expect(metersToRadiusSliderPos(500)).toBe(200);
    expect(metersToRadiusSliderPos(1000)).toBe(400);
    expect(metersToRadiusSliderPos(1500)).toBe(600);
    expect(metersToRadiusSliderPos(2000)).toBe(800);
    expect(metersToRadiusSliderPos(5000)).toBe(1000);

    expect(radiusSliderPosToMeters(0)).toBe(0);
    expect(radiusSliderPosToMeters(200)).toBe(500);
    expect(radiusSliderPosToMeters(400)).toBe(1000);
    expect(radiusSliderPosToMeters(600)).toBe(1500);
    expect(radiusSliderPosToMeters(800)).toBe(2000);
    expect(radiusSliderPosToMeters(1000)).toBe(5000);
  });

  it('renders numeric-only clusters, dot-only pins at medium zoom, and dot + short price bubble (no daycare name) at street zoom', async () => {
    const L = await import('leaflet');
    const divIconMock = vi.mocked(L.default.divIcon);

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
      price_pill_short_he: price !== null ? `₪${price.toLocaleString()}` : 'טרם דווח',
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
        regulated_symbol_max_price_nis: 2866,
        annual_gap_11_months_nis: null,
        summary_he: '',
      },
      yoy_price_history: [],
      individual_reports: [],
      reliance_disclaimer_he: '',
    });

    const items = [
      makeItem('p1', 'גן השמש', 32.08, 34.78, null),
      makeItem('p2', 'גן הירח', 32.2, 34.9, 5600),
      makeItem('c1', 'מעון א', 31.9, 34.8, null),
      makeItem('c2', 'מעון ב', 31.901, 34.801, null),
    ];

    // At medium zoom (13): individual pins are dot-only (no names, no callouts), clusters show number only ("2", no "גנים")
    mockCurrentZoom = 13;
    divIconMock.mockClear();
    const { unmount } = render(
      <DaycareMap
        items={items}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={vi.fn()}
        onOpenFullProfile={vi.fn()}
      />
    );

    const zoom13Htmls = divIconMock.mock.calls.map((call) =>
      String((call[0] as { html?: string })?.html || '')
    );
    expect(zoom13Htmls.some((h) => h.includes('cluster-count-only') && h.includes('>2<') && !h.includes('גנים'))).toBe(true);
    expect(zoom13Htmls.some((h) => h.includes('dot-only'))).toBe(true);
    expect(zoom13Htmls.some((h) => h.includes('map-pin-price-callout'))).toBe(false);
    unmount();

    // At street zoom (16): priced pin shows dot + white callout price bubble ("₪5,600") WITHOUT daycare name in inner text; unpriced pin stays dot-only
    mockCurrentZoom = 16;
    divIconMock.mockClear();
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
      />
    );
    const zoom16Htmls = divIconMock.mock.calls.map((call) =>
      String((call[0] as { html?: string })?.html || '')
    );
    expect(
      zoom16Htmls.some(
        (h) =>
          h.includes('map-pin-price-callout') &&
          h.includes('<span>₪5,600</span>')
      )
    ).toBe(true);
    mockCurrentZoom = 13;
  });

  it('renders numeric-only co-located stack pin, Red Address Pin, GeoJSON boundaries, and On-Map Radius bottom sheet', async () => {
    const L = await import('leaflet');
    const markerMock = vi.mocked(L.default.marker);
    const divIconMock = vi.mocked(L.default.divIcon);
    markerMock.mockClear();
    divIconMock.mockClear();
    mockGeoJson.mockClear();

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
        price_pill_short_he: 'טרם דווח',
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
          regulated_symbol_max_price_nis: 2866,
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
        price_formatted_he: '₪2,866 לחודש',
        price_pill_short_he: '₪2,866',
        trust_badge_he: '',
        headline_price_nis: 2866,
        min_price_nis: 2866,
        max_price_nis: 2866,
        active_reports_count: 1,
        school_year: 2027,
        activity_hours_summary_he: null,
        yoy_trend_summary_he: null,
        benchmark_neighborhood_summary_he: null,
        regulatory_context_he: '',
        price_cohorts: [],
        relative_benchmarks: [],
        regulated_benchmark_comparison: {
          regulated_symbol_max_price_nis: 2866,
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
    const onRadiusChange = vi.fn();
    const onToggleRadiusActive = vi.fn();
    const onClearAddress = vi.fn();

    const { rerender } = render(
      <DaycareMap
        items={sameSpotItems}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        addressPin={{
          label: 'רוטשילד 10, תל אביב',
          lat: 32.065,
          lon: 34.775,
          showRedPin: true,
        }}
        areaBoundaryGeoJson={{
          type: 'Polygon',
          coordinates: [[[34.77, 32.06], [34.78, 32.06], [34.78, 32.07], [34.77, 32.06]]],
        }}
        addressRadiusMeters={1000}
        isRadiusActive={true}
        onToggleRadiusActive={onToggleRadiusActive}
        onAddressRadiusChange={onRadiusChange}
        onClearAddressPin={onClearAddress}
        onSelectDaycare={onSelectDaycare}
        onOpenFullProfile={onOpenFullProfile}
      />
    );

    const htmls = divIconMock.mock.calls.map((c) =>
      String((c[0] as { html?: string })?.html || '')
    );
    // Co-located stack pin shows ONLY the number "2" inside .pill-text (no "מסגרות" text or 📚 icon)
    expect(
      htmls.some(
        (h) =>
          h.includes('co-located-stack-pin') &&
          h.includes('<span class="pill-text">2</span>') &&
          !h.includes('📚')
      )
    ).toBe(true);
    // Red SVG address pin is rendered for exact address
    expect(htmls.some((h) => h.includes('map-red-address-pin'))).toBe(true);
    // Area boundary GeoJSON polygon is rendered
    expect(mockGeoJson).toHaveBeenCalledTimes(1);

    // Floating Radius button opens the "קביעת רדיוס" bottom sheet over the map
    const radiusFab = screen.getByRole('button', { name: /קביעת רדיוס סביב המיקום הנבחר/ });
    expect(radiusFab).toHaveTextContent('1 ק״מ');
    fireEvent.click(radiusFab);

    const radiusDialog = screen.getByRole('dialog', { name: 'קביעת רדיוס' });
    expect(radiusDialog).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '2 ק״מ' }));
    expect(onRadiusChange).toHaveBeenCalledWith(2000);

    fireEvent.click(screen.getByRole('button', { name: 'מ׳' }));
    const numInput = screen.getByLabelText('הזנת רדיוס ידנית') as HTMLInputElement;
    // Typing single digit "5" in meters while focused must NOT jump to "100"
    fireEvent.focus(numInput);
    fireEvent.change(numInput, { target: { value: '5' } });
    expect(numInput.value).toBe('5');
    fireEvent.change(numInput, { target: { value: '750' } });
    expect(onRadiusChange).toHaveBeenCalledWith(750);

    // Selecting "0 ק״מ" disables radius cleanly just like "ביטול רדיוס"
    fireEvent.click(screen.getByRole('button', { name: '0 ק״מ' }));
    expect(onToggleRadiusActive).toHaveBeenCalledWith(false);
    expect(onClearAddress).not.toHaveBeenCalled();

    // "ביטול רדיוס" disables ONLY the radius circle (onToggleRadiusActive(false)) without clearing the selected address!
    fireEvent.click(screen.getByRole('button', { name: 'ביטול רדיוס' }));
    expect(onToggleRadiusActive).toHaveBeenCalledWith(false);
    expect(onClearAddress).not.toHaveBeenCalled();

    // Selecting a daycare inside a co-located stack must NOT render a Peek Card
    rerender(
      <DaycareMap
        items={sameSpotItems}
        selectedId="dup-1"
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        onSelectDaycare={onSelectDaycare}
        onOpenFullProfile={onOpenFullProfile}
      />
    );
    expect(screen.queryByLabelText('תצוגה מקדימה של מסגרת')).toBeNull();

    // Street without house number (showRedPin: false): highlights street GeoJSON WITHOUT placing a Red Pin
    divIconMock.mockClear();
    rerender(
      <DaycareMap
        items={[]}
        selectedId={null}
        hoveredId={null}
        colorMode="relative_price"
        cityMedianPriceNis={5400}
        flyToTarget={null}
        addressPin={{
          label: 'רוטשילד, תל אביב - יפו',
          lat: 32.065,
          lon: 34.775,
          showRedPin: false,
        }}
        areaBoundaryGeoJson={{
          type: 'LineString',
          coordinates: [[34.77, 32.06], [34.78, 32.07]],
        }}
        isRadiusActive={false}
        onSelectDaycare={onSelectDaycare}
        onOpenFullProfile={onOpenFullProfile}
      />
    );
    const streetHtmls = divIconMock.mock.calls.map((c) =>
      String((c[0] as { html?: string })?.html || '')
    );
    expect(streetHtmls.some((h) => h.includes('map-red-address-pin'))).toBe(false);
  });
});
