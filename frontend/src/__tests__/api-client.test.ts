import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DaycareDetailDto,
  decodeCompactMapPins,
  decodeCompactUuid,
  fetchAutocompleteLocations,
  fetchDaycareDetails,
  fetchDaycaresList,
  filterDaycaresClientSide,
  mapLicenseStatus,
  normalizeBackendMapPin,
  setInMemoryDaycaresForTesting,
  submitCorrectionRequest,
  submitParentReport,
  withdrawParentReport,
} from '../services/api-client';

describe('API Client & Backend-to-Frontend DTO Adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('maps raw Backend DaycareListItemDto safely without undefined crashes (white-screen regression)', async () => {
    const mockBackendResponse = {
      items: [
        {
          daycare_id: 'backend-uuid-1',
          display_name: 'גן השחר הרשמי',
          city_code: 5000,
          city_name_he: 'תל אביב - יפו',
          full_address_public: 'דיזנגוף 100, תל אביב - יפו',
          location: { lat: 32.081, lng: 34.774 },
          age_groups_supported: ['0_3'],
          license_status: 'licensed',
          is_subsidized_symbol: false,
          moe_symbol: '419999',
          mol_symbol: null,
          official_phone_public: '03-5559999',
          has_active_stop_order: false,
          regulatory_context_he: 'מופיע במרשם משרד החינוך.',
          price_summary_current_year: {
            school_year: 2027,
            reports_count: 4,
            primary_pin_price_nis: 5500,
            min_price_nis: 5400,
            max_price_nis: 5700,
            price_display_mode: 'median_consensus',
            price_trust_tier: 'tier_2_parent_consensus',
            formatted_header_he: '₪5,500 לחודש (חציון)',
            formatted_pin_he: '✓ ₪5,500',
          },
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockBackendResponse), { status: 200 })
    );

    const items = await fetchDaycaresList();
    expect(items).toHaveLength(1);
    const d = items[0];

    expect(d.id).toBe('backend-uuid-1');
    expect(d.name).toBe('גן השחר הרשמי');
    expect(d.lat).toBe(32.081);
    expect(d.lon).toBe(34.774);
    expect(d.target_age_groups).toEqual(['0_3_mixed']);
    expect(d.headline_price_nis).toBe(5500);
    expect(d.display_mode).toBe('median');
    // Arrays must always be initialized so modals never crash on .map()
    expect(Array.isArray(d.price_cohorts)).toBe(true);
    expect(Array.isArray(d.relative_benchmarks)).toBe(true);
    expect(Array.isArray(d.yoy_price_history)).toBe(true);
    expect(Array.isArray(d.individual_reports)).toBe(true);
    expect(d.regulated_benchmark_comparison.regulated_symbol_max_price_nis).toBe(2515);
  });

  it('parses both JSON array and legacy PostgreSQL string age_groups ("{3_6}", "{0_1,1_2,2_3}") accurately', async () => {
    // Regression test for MoE 3-6 kindergartens accidentally displaying as 0-3 when PG returned "{3_6}"
    const pinFromPgString = normalizeBackendMapPin({
      id: 'kindergarten-624957',
      name: 'אדמונית',
      city_code: 6400,
      city_name_he: 'הרצליה',
      address: 'הרצליה',
      age_groups: '{3_6}',
      moe_symbol: '624957',
      lat: 32.161082,
      lng: 34.832583,
      track: 'municipal_tzaharon',
      license_status: 'active_license',
      subsidized: false,
    });
    expect(pinFromPgString.target_age_groups).toEqual(['3_6']);
    expect(pinFromPgString.age_group_label_he).toContain('3–6');

    const pinFromArray = normalizeBackendMapPin({
      id: 'daycare-0-3',
      name: 'מעון השחר',
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'דיזנגוף 10',
      age_groups: '{0_1,1_2,2_3}',
      lat: 32.08,
      lng: 34.77,
      track: 'symbol_regulated',
      license_status: 'symbol_recognized',
      subsidized: true,
    });
    expect(pinFromArray.target_age_groups).toEqual(['0_1', '1_2', '2_3']);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          daycare: {
            daycare_id: 'kindergarten-624957',
            display_name: 'אדמונית',
            city_code: 6400,
            city_name_he: 'הרצליה',
            full_address_public: 'הרצליה',
            location: { lat: 32.161082, lng: 34.832583 },
            age_groups_supported: '{3_6}',
            license_status: 'active_license',
            is_subsidized_symbol: false,
            moe_symbol: '624957',
          },
        }),
        { status: 200 }
      )
    );
    const detail = await fetchDaycareDetails('kindergarten-624957');
    expect(detail?.target_age_groups).toEqual(['3_6']);
    expect(detail?.age_group_label_he).toBe('גילאי 3–6');
  });

  it('filters multi-age 0_3, private vs municipal_tzaharon vs subsidized tracks, and all feature flags accurately', () => {
    const private03 = normalizeBackendMapPin({
      id: 'd-priv-03',
      name: 'גן פרטי רב-גילי',
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'דיזנגוף 10',
      age_groups: ['0_1', '1_2', '2_3'],
      lat: 32.08,
      lng: 34.77,
      track: 'private_full_day',
      license_status: 'active_license',
      subsidized: false,
      includes_nutrition: true,
      includes_friday: true,
      shelter_status: 'yes',
      cameras_0_3_status: 'yes',
      has_phone: true,
      price_nis: 5200,
      reports_count: 2,
    });
    const municipal36 = normalizeBackendMapPin({
      id: 'd-muni-36',
      name: 'גן עירייה אדמונית',
      city_code: 6400,
      city_name_he: 'הרצליה',
      address: 'הרצליה',
      age_groups: ['3_6'],
      lat: 32.16,
      lng: 34.83,
      track: 'municipal_tzaharon',
      license_status: 'active_license',
      subsidized: false,
      sanction: false,
    });
    const private36 = normalizeBackendMapPin({
      id: 'd-priv-36',
      name: 'גן פרטי 3-6',
      city_code: 6400,
      city_name_he: 'הרצליה',
      address: 'הרצליה 5',
      age_groups: ['3_6'],
      lat: 32.16,
      lng: 34.83,
      track: 'private_full_day',
      license_status: 'active_license',
      subsidized: false,
      sanction: true,
    });
    const subsidized03 = normalizeBackendMapPin({
      id: 'd-sub-03',
      name: 'מעון סמל',
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'ארלוזורוב 5',
      age_groups: ['0_1', '1_2', '2_3'],
      lat: 32.08,
      lng: 34.78,
      track: 'symbol_regulated',
      license_status: 'symbol_recognized',
      subsidized: true,
    });

    const all = [private03, municipal36, private36, subsidized03];
    const base = {
      searchTerm: '',
      ageGroups: [] as string[],
      licensing: [] as string[],
      subsidy: [] as string[],
      features: [] as string[],
      priceMin: null,
      priceMax: null,
      hasPriceOnly: false,
    };

    // 1. Multi-age 0_3 matches daycares with ['0_1', '1_2', '2_3']!
    const multiAge = filterDaycaresClientSide(all, { ...base, ageGroups: ['0_3'] });
    expect(multiAge.map((d) => d.id)).toEqual(['d-priv-03', 'd-sub-03']);

    // 2. Private free-market ('no') excludes municipal public kindergartens!
    const privOnly = filterDaycaresClientSide(all, { ...base, subsidy: ['no'] });
    expect(privOnly.map((d) => d.id)).toEqual(['d-priv-03', 'd-priv-36']);

    // 3. Municipal kindergarten / tzaharon ('tzaharon') excludes private 3-6 kindergartens!
    const muniOnly = filterDaycaresClientSide(all, { ...base, subsidy: ['tzaharon'] });
    expect(muniOnly.map((d) => d.id)).toEqual(['d-muni-36']);

    // 4. Subsidized 0-3 ('yes')
    const subOnly = filterDaycaresClientSide(all, { ...base, subsidy: ['yes'] });
    expect(subOnly.map((d) => d.id)).toEqual(['d-sub-03']);

    // 5. All feature flags work end-to-end
    const allFeatures = filterDaycaresClientSide(all, {
      ...base,
      features: [
        'includes_nutrition',
        'no_sanctions',
        'includes_friday',
        'has_shelter',
        'has_cameras',
        'has_phone',
      ],
    });
    expect(allFeatures.map((d) => d.id)).toEqual(['d-priv-03']);

    const noSanctions = filterDaycaresClientSide(all, {
      ...base,
      features: ['no_sanctions'],
    });
    expect(noSanctions.map((d) => d.id)).not.toContain('d-priv-36');

    // Price range keeps unpriced daycares unless hasPriceOnly is explicitly checked
    const rangeOnly = filterDaycaresClientSide(all, {
      ...base,
      priceMin: 2000,
      priceMax: 3000,
      hasPriceOnly: false,
    });
    expect(rangeOnly.some((d) => d.display_mode === 'no_price')).toBe(true);
    expect(
      rangeOnly.every(
        (d) =>
          d.display_mode === 'no_price' ||
          ((d.headline_price_nis ?? 0) >= 2000 && (d.headline_price_nis ?? 0) <= 3000)
      )
    ).toBe(true);

    const rangeWithPriceOnly = filterDaycaresClientSide(all, {
      ...base,
      priceMin: 2000,
      priceMax: 3000,
      hasPriceOnly: true,
    });
    expect(rangeWithPriceOnly.every((d) => d.display_mode !== 'no_price')).toBe(true);
  });

  it('maps raw Backend DaycareDetailDto (GET /api/v1/daycares/:id) into full 5-block DTO', async () => {
    const mockDetail = {
      daycare: {
        daycare_id: 'backend-uuid-2',
        display_name: 'מעון האורנים',
        city_code: 5000,
        city_name_he: 'תל אביב - יפו',
        full_address_public: 'אבן גבירול 50, תל אביב - יפו',
        location: { lat: 32.078, lng: 34.781 },
        age_groups_supported: ['1_2'],
        license_status: 'in_process',
        is_subsidized_symbol: false,
        moe_symbol: '411222',
        operator_entity_name: 'האורנים בע"מ',
        has_active_stop_order: false,
        regulatory_context_he: 'בתהליך רישוי.',
      },
      price_matrix_by_age: [
        {
          school_year: 2027,
          school_year_label: 'תשפ"ז (2026–2027)',
          age_group: '1_2',
          age_group_label_he: 'פעוטות צעירים',
          framework_track: 'private_full_day',
          is_full_day: true,
          reports_count: 3,
          price_display_mode: 'median_consensus',
          representative_price_nis: 5400,
          min_price_nis: 5200,
          max_price_nis: 5600,
          p25_price_nis: 5300,
          p75_price_nis: 5500,
        },
      ],
      price_history_yoy: [
        {
          school_year: 2026,
          school_year_label: 'תשפ"ו',
          age_group: '1_2',
          representative_price_nis: 5000,
          reports_count: 2,
          yoy_diff_nis: null,
          yoy_diff_pct: null,
        },
        {
          school_year: 2027,
          school_year_label: 'תשפ"ז',
          age_group: '1_2',
          representative_price_nis: 5400,
          reports_count: 3,
          yoy_diff_nis: 400,
          yoy_diff_pct: 8.0,
        },
      ],
      benchmarks: {
        regulated_symbol_benchmark_nis: 2515,
        private_vs_regulated_annual_gap_nis: 31735,
        comparisons: [
          {
            benchmark_scope: 'radius_1km',
            label_he: 'רדיוס 1 ק"מ',
            sample_daycares_n: 8,
            median_price_nis: 5550,
            p25_price_nis: 5300,
            p75_price_nis: 5800,
            diff_from_median_nis: -150,
            diff_from_median_pct: -2.7,
          },
        ],
      },
      individual_reports: [
        {
          school_year: 2027,
          school_year_label: 'תשפ"ז',
          source_type: 'parent_google_oidc',
          source_label_he: 'דיווח הורה מאומת',
          monthly_list_price_nis: 5400,
          age_group: '1_2',
          framework_track: 'private_full_day',
          hours_sun_thu_start: '07:30',
          hours_sun_thu_end: '16:30',
          includes_friday: true,
          hours_fri_start: '07:30',
          hours_fri_end: '12:30',
          includes_nutrition: true,
        },
      ],
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify(mockDetail), { status: 200 })
    );

    const detail = await fetchDaycareDetails('backend-uuid-2');
    expect(detail).not.toBeNull();
    expect(detail?.id).toBe('backend-uuid-2');
    expect(detail?.price_cohorts).toHaveLength(1);
    expect(detail?.yoy_price_history).toHaveLength(2);
    expect(detail?.relative_benchmarks).toHaveLength(1);
    expect(detail?.individual_reports).toHaveLength(1);
    expect(detail?.regulated_benchmark_comparison.annual_gap_11_months_nis).toBe(
      31735
    );
  });

  it('returns empty list when Backend returns empty items (clean DB, no hardcoded fallback)', async () => {
    setInMemoryDaycaresForTesting([]);
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ items: [] }), { status: 200 })
    );

    const items = await fetchDaycaresList();
    expect(items).toEqual([]);
  });

  it('filters daycares accurately by searchTerm, ageGroups, licensing, subsidy and features', async () => {
    const testItems: DaycareDetailDto[] = [
      {
        id: 'test-1',
        name: 'גן בדיקה 1',
        city_code: 5000,
        city_name_he: 'תל אביב - יפו',
        address: 'רחוב הבדיקה 1, תל אביב - יפו',
        lat: 32.08,
        lon: 34.78,
        target_age_groups: ['1_2'],
        age_group_label_he: '1–2',
        is_subsidized: false,
        license_status: 'licensed',
        license_status_label_he: 'רישיון הפעלה בתוקף',
        license_icon_code: 'valid',
        ministry_edu_symbol: '111111',
        labor_Cross_symbol: null,
        operator_name: 'בדיקה',
        phone_official: null,
        has_active_stop_order: false,
        display_mode: 'single',
        price_Trust_tier: 'single_parent_report',
        price_formatted_he: '₪5,000',
        price_pill_short_he: '₪5,000',
        trust_badge_he: 'דיווח בודד',
        headline_price_nis: 5000,
        min_price_nis: 5000,
        max_price_nis: 5000,
        active_reports_count: 1,
        school_year: 2027,
        activity_hours_summary_he: 'א׳–ה׳ 07:30–16:30',
        yoy_trend_summary_he: null,
        benchmark_neighborhood_summary_he: null,
        regulatory_context_he: 'רשמי.',
        price_cohorts: [],
        relative_benchmarks: [],
        regulated_benchmark_comparison: {
          regulated_symbol_max_price_nis: 2515,
          annual_gap_11_months_nis: null,
          summary_he: '',
        },
        yoy_price_history: [],
        individual_reports: [],
        reliance_disclaimer_he: 'כתב ויתור.',
      },
      {
        id: 'test-2',
        name: 'גן עירייה 3–6',
        city_code: 5000,
        city_name_he: 'תל אביב - יפו',
        address: 'רחוב הבדיקה 2, תל אביב - יפו',
        lat: 32.09,
        lon: 34.79,
        target_age_groups: ['3_6'],
        age_group_label_he: '3–6',
        is_subsidized: true,
        license_status: 'municipal_verified',
        license_status_label_he: 'גן רשמי',
        license_icon_code: 'valid',
        ministry_edu_symbol: '222222',
        labor_Cross_symbol: null,
        operator_name: 'עירייה',
        phone_official: null,
        has_active_stop_order: false,
        display_mode: 'no_price',
        price_Trust_tier: 'no_price',
        price_formatted_he: 'טרם דווח',
        price_pill_short_he: '+ הוסף מחיר',
        trust_badge_he: 'ממתין לדיווח',
        headline_price_nis: null,
        min_price_nis: null,
        max_price_nis: null,
        active_reports_count: 0,
        school_year: 2027,
        activity_hours_summary_he: null,
        yoy_trend_summary_he: null,
        benchmark_neighborhood_summary_he: null,
        regulatory_context_he: 'רשמי.',
        price_cohorts: [],
        relative_benchmarks: [],
        regulated_benchmark_comparison: {
          regulated_symbol_max_price_nis: 980,
          annual_gap_11_months_nis: null,
          summary_he: '',
        },
        yoy_price_history: [],
        individual_reports: [],
        reliance_disclaimer_he: 'כתב ויתור.',
      },
    ];
    setInMemoryDaycaresForTesting(testItems);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    const items = await fetchDaycaresList();
    expect(items).toHaveLength(2);

    const byAge36 = filterDaycaresClientSide(items, {
      searchTerm: '',
      ageGroups: ['3_6'],
      licensing: [],
      subsidy: [],
      features: [],
    });
    expect(byAge36.every((d) => d.target_age_groups.includes('3_6'))).toBe(true);

    const hasPriceOnly = filterDaycaresClientSide(items, {
      searchTerm: '',
      ageGroups: [],
      licensing: [],
      subsidy: [],
      features: ['has_price_only'],
    });
    expect(hasPriceOnly.every((d) => d.display_mode !== 'no_price')).toBe(true);
  });

  it('supports offline fallback for autocomplete, report submission, withdraw and corrections', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const suggestions = await fetchAutocompleteLocations('תל אביב');
    expect(suggestions.length).toBeGreaterThan(0);

    const items = await fetchDaycaresList();
    const target = items[0];
    expect(target).toBeDefined();

    const reportRes = await submitParentReport({
      daycare_id: target.id,
      turnstile_token: 'test-token',
      legal_declaration_accepted: true,
      items: [
        {
          school_year: 2027,
          age_group: '1_2',
          monthly_price_nis: 5650,
          start_time_weekday: '07:30',
          end_time_weekday: '16:30',
          includes_friday: true,
          friday_start_time: '07:30',
          friday_end_time: '12:30',
          includes_nutrition: true,
          is_municipal_tzaharon_only: false,
          outlier_confirmed_by_user: false,
        },
      ],
    });
    expect(reportRes.status).toBe('accepted');
    expect(reportRes.updatedDaycare).not.toBeNull();

    const withdrawRes = await withdrawParentReport({
      daycare_id: target.id,
      school_year: 2027,
      turnstile_token: 'test-token',
    });
    expect(withdrawRes.status).toBe('accepted');

    const corrRes = await submitCorrectionRequest({
      daycare_id: target.id,
      error_category: 'wrong_price_outlier',
      submitter_role: 'parent',
      turnstile_token: 'test-token',
    });
    expect(corrRes.status).toBe('accepted');
  });

  it('sends valid Backend wire format for /api/v1/auth/google, /api/v1/reports (including 0_3_mixed -> 0_3) and /api/v1/reports/withdraw', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input, init) => {
        const url = String(input);
        if (url === '/api/v1/auth/google') {
          const body = JSON.parse(String(init?.body || '{}'));
          expect(body.id_token).toMatch(/^dev_sub_\d{10,30}$/);
          return new Response(JSON.stringify({ status: 'authenticated' }), {
            status: 200,
          });
        }
        if (url === '/api/v1/reports') {
          const body = JSON.parse(String(init?.body || '{}'));
          expect(body.monthly_list_price_nis).toBe(940);
          expect(body.age_group).toBe('0_3');
          expect(body.is_standard_list_price_confirmed).toBe(true);
          expect(body.hours_sun_thu_start).toBe('07:30');
          expect(body.hours_sun_thu_end).toBe('16:30');
          return new Response(
            JSON.stringify({ status: 'recorded', message_he: 'נקלט' }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/reports/withdraw') {
          const body = JSON.parse(String(init?.body || '{}'));
          expect(body.daycare_id).toBe('daycare-abc');
          expect(body.school_year).toBe(2027);
          expect(body.age_group).toBe('1_2');
          return new Response(
            JSON.stringify({ status: 'processed', message_he: 'בוטל' }),
            { status: 200 }
          );
        }
        if (url.startsWith('/api/v1/daycares/')) {
          return new Response(JSON.stringify({}), { status: 404 });
        }
        return new Response('', { status: 404 });
      }
    );

    const submitRes = await submitParentReport({
      daycare_id: 'daycare-abc',
      turnstile_token: 'turnstile_managed_background_token',
      legal_declaration_accepted: true,
      items: [
        {
          school_year: 2027,
          age_group: '0_3_mixed',
          monthly_price_nis: 940,
          start_time_weekday: '07:30',
          end_time_weekday: '16:30',
          includes_friday: false,
          includes_nutrition: true,
          is_municipal_tzaharon_only: false,
          outlier_confirmed_by_user: true,
        },
      ],
    });
    expect(submitRes.status).toBe('accepted');

    const withdrawRes = await withdrawParentReport({
      daycare_id: 'daycare-abc',
      school_year: 2027,
      age_group: '1_2',
      turnstile_token: 'turnstile_managed_background_token',
    });
    expect(withdrawRes.status).toBe('accepted');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/reports/withdraw',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('maps every PostgreSQL license_status_enum and subsidized flag accurately in mapLicenseStatus & normalizeBackendMapPin', () => {
    expect(mapLicenseStatus('active_license', false).iconCode).toBe('valid');
    expect(mapLicenseStatus('symbol_recognized', true).iconCode).toBe('valid');
    expect(mapLicenseStatus('municipal_verified', false).iconCode).toBe('valid');
    expect(mapLicenseStatus('in_licensing_process', false).iconCode).toBe(
      'in_progress'
    );
    expect(mapLicenseStatus('stop_order_active', false).iconCode).toBe(
      'did_not_apply'
    );

    const licensedPin = normalizeBackendMapPin({
      id: 'u1',
      name: 'גן א',
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'דיזנגוף 1',
      age_groups: ['3_6'],
      lat: 32.08,
      lng: 34.78,
      license_status: 'active_license',
      subsidized: false,
      stop_order: false,
      sanction: false,
      price_nis: null,
      reports_count: 0,
    });
    expect(licensedPin.license_icon_code).toBe('valid');
    expect(licensedPin.license_status).toBe('licensed');
    expect(licensedPin.is_subsidized).toBe(false);

    const subsidizedPin = normalizeBackendMapPin({
      id: 'u2',
      name: 'מעון ויצו',
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'ארלוזורוב 5',
      age_groups: ['0_1', '1_2', '2_3'],
      lat: 32.085,
      lng: 34.785,
      license_status: 'symbol_recognized',
      subsidized: true,
      stop_order: false,
      sanction: true,
      price_nis: 2515,
      reports_count: 3,
    });
    expect(subsidizedPin.license_icon_code).toBe('valid');
    expect(subsidizedPin.is_subsidized).toBe(true);
    expect(subsidizedPin.has_official_sanction).toBe(true);

    const inProgressPin = normalizeBackendMapPin({
      id: 'u3',
      name: 'פעוטון ב',
      city_code: 5000,
      lat: 32.09,
      lng: 34.79,
      license_status: 'in_licensing_process',
      subsidized: false,
    });
    expect(inProgressPin.license_icon_code).toBe('in_progress');
    expect(inProgressPin.license_status).toBe('in_process');
  });

  it('decodes compact map_pins_compact v2 wire format with full field parity', () => {
    const flags = 1 | 4 | 8 | 16 | 32 | 64 | 512;
    const decoded = decodeCompactMapPins({
      v: 2,
      dict: {
        cities: [[5000, 'תל אביב - יפו']],
        tracks: ['symbol_regulated', 'municipal_tzaharon'],
        licenses: ['symbol_recognized', 'active_license'],
        ages: [['0_1', '1_2', '2_3'], ['3_6']],
      },
      rows: [
        [
          'dc-1',
          'מעון הורד',
          0,
          'ארלוזורוב 5',
          0,
          32.085,
          34.785,
          0,
          0,
          flags,
          '624957',
          '9988',
          2515,
          3,
          '₪2,515',
        ],
        ['dc-2', 'גן אדמונית', 0, '', 1, 32.16, 34.84, 1, 1, 0],
      ],
    });

    expect(decoded).toHaveLength(2);
    expect(decoded[0]).toMatchObject({
      id: 'dc-1',
      name: 'מעון הורד',
      city_code: 5000,
      city_name_he: 'תל אביב - יפו',
      address: 'ארלוזורוב 5',
      target_age_groups: ['0_1', '1_2', '2_3'],
      is_subsidized: true,
      has_official_sanction: true,
      has_phone: true,
      includes_friday: true,
      includes_nutrition: true,
      shelter_status: 'yes',
      cameras_0_3_status: 'no',
      ministry_edu_symbol: '624957',
      labor_Cross_symbol: '9988',
      headline_price_nis: 2515,
      active_reports_count: 3,
      display_mode: 'median',
    });

    expect(decoded[1]).toMatchObject({
      id: 'dc-2',
      address: 'תל אביב - יפו',
      target_age_groups: ['3_6'],
      framework_track: 'municipal_tzaharon',
      license_status: 'licensed',
      headline_price_nis: null,
      display_mode: 'no_price',
      shelter_status: 'unknown',
      cameras_0_3_status: 'unknown',
    });

    // Base64url-encoded 16-byte UUID decodes back to canonical hyphenated UUID
    expect(decodeCompactUuid('zOZp2Y4wSQq0WIpPRj2dmw')).toBe(
      'cce669d9-8e30-490a-b458-8a4f463d9d9b'
    );
    expect(decodeCompactUuid('dc-1')).toBe('dc-1');
  });
});
