import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FiltersBar, ActiveFilters } from '../components/shell/FiltersBar';
import {
  DaycareListTable,
  formatCompactAgeRange,
} from '../components/shell/DaycareListTable';
import { DaycareDetailDto } from '../services/api-client';

const SAMPLE_ITEM: DaycareDetailDto = {
  id: 'test-daycare-1',
  name: 'מעון כוכב הצפון',
  city_code: 5000,
  city_name_he: 'תל אביב - יפו',
  address: 'ארלוזורוב 42, תל אביב - יפו',
  lat: 32.0882,
  lon: 34.7818,
  target_age_groups: ['1_2'],
  age_group_label_he: 'לידה עד 3',
  is_subsidized: false,
  license_status: 'licensed',
  license_status_label_he: 'רישיון הפעלה בתוקף',
  license_icon_code: 'valid',
  ministry_edu_symbol: '410923',
  labor_Cross_symbol: null,
  operator_name: 'כוכב הצפון בע"מ',
  phone_official: '03-5551234',
  has_active_stop_order: false,
  display_mode: 'median',
  price_Trust_tier: 'community_consensus',
  price_formatted_he: '₪5,600 לחודש (חציון)',
  price_pill_short_he: '✓ ₪5,600',
  trust_badge_he: '✓ מידע הורים מאומת (4 דיווחים)',
  headline_price_nis: 5600,
  min_price_nis: 5500,
  max_price_nis: 5750,
  active_reports_count: 4,
  school_year: 2027,
  activity_hours_summary_he: 'א׳–ה׳ 07:30–16:30',
  yoy_trend_summary_he: null,
  benchmark_neighborhood_summary_he: null,
  regulatory_context_he: 'רישיון בתוקף.',
  price_cohorts: [],
  relative_benchmarks: [],
  regulated_benchmark_comparison: {
    regulated_symbol_max_price_nis: 2515,
    annual_gap_11_months_nis: 33935,
    summary_he: 'פער שנתי.',
  },
  yoy_price_history: [],
  individual_reports: [],
  reliance_disclaimer_he: 'כתב ויתור.',
};

describe('FiltersBar & DaycareListTable', () => {
  it('opens anchored dropdown menus by default, live-filters options, shows active filter chips, and switches map color mode', () => {
    const onFiltersChange = vi.fn();
    const onColorModeChange = vi.fn();
    const filters: ActiveFilters = {
      searchTerm: 'תל אביב',
      ageGroups: ['1_2'],
      licensing: [],
      subsidy: [],
      features: [],
    };

    render(
      <FiltersBar
        filters={filters}
        colorMode="relative_price"
        onColorModeChange={onColorModeChange}
        onFiltersChange={onFiltersChange}
      />
    );

    // Search clear button clears search term
    fireEvent.click(screen.getByLabelText('ניקוי טקסט החיפוש'));
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ searchTerm: '' })
    );

    // Active filter chip is rendered and can be removed directly
    const removeChipBtn = screen.getByLabelText(/הסרת סינון: פעוטות צעירים/);
    fireEvent.click(removeChipBtn);
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ ageGroups: [] })
    );

    // Open Age filter dropdown (not modal dialog)
    fireEvent.click(screen.getByRole('button', { name: /^גיל/ }));
    const menu = screen.getByRole('menu');
    expect(menu.parentElement).toBe(document.body);
    expect(menu).toHaveTextContent('תינוקות (לידה עד שנה)');

    // Clicking an option live-updates filters
    fireEvent.click(screen.getByText('תינוקות (לידה עד שנה)'));
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ ageGroups: ['1_2', '0_1'] })
    );

    // Close via Esc
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    // Open Map Color Mode dropdown from left button in filters bar
    fireEvent.click(screen.getByLabelText('בחירת מצב צביעת סיכות המפה'));
    const colorMenu = screen.getByRole('menu');
    expect(colorMenu).toHaveTextContent('רמת מחיר יחסית וסבסוד');
    expect(colorMenu).toHaveTextContent('סטטוס רישוי ופיקוח רשמי');
    expect(colorMenu).toHaveTextContent('מספר דיווחי הורים מאומתים');

    fireEvent.click(screen.getByText('סטטוס רישוי ופיקוח רשמי'));
    expect(onColorModeChange).toHaveBeenCalledWith('supervision_status');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('toggles filter bar expanded/collapsed state and rotates filter icon smoothly', () => {
    render(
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
      />
    );

    const toggleBtn = screen.getByLabelText('פתיחת וסגירת סרגל פילטרים');
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(toggleBtn).toHaveClass('expanded');
    expect(toggleBtn).not.toHaveClass('collapsed');
    expect(screen.getByRole('button', { name: /^גיל/ })).toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(toggleBtn).toHaveClass('collapsed');
    expect(screen.queryByRole('button', { name: /^גיל/ })).not.toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'true');
    expect(toggleBtn).toHaveClass('expanded');
  });

  it('merges contiguous and non-contiguous age groups into compact numeric ranges', () => {
    expect(formatCompactAgeRange(['0_1', '1_2', '2_3'])).toBe('0–3');
    expect(formatCompactAgeRange(['0_1', '1_2', '2_3', '3_6'])).toBe('0–6');
    expect(formatCompactAgeRange(['1_2', '3_6'])).toBe('1–2, 3–6');
    expect(formatCompactAgeRange(['0_3_mixed'])).toBe('0–3');
    expect(formatCompactAgeRange(['3_6'])).toBe('3–6');
  });

  it('renders streamlined DaycareListTable columns, compact prices, subsidy badge, Maps/tel links, and concise expanded card', () => {
    const onSelectId = vi.fn();
    const onOpenFullProfile = vi.fn();
    const onReport = vi.fn();
    const onFlagError = vi.fn();
    const onExportExcel = vi.fn();

    const subsidizedNoPriceItem: DaycareDetailDto = {
      ...SAMPLE_ITEM,
      id: 'test-daycare-2',
      name: 'מעון ויצו',
      target_age_groups: ['0_1', '1_2', '2_3'],
      is_subsidized: true,
      has_official_sanction: true,
      official_sanction_text: 'הפעלה ללא רישיון בתוקף',
      display_mode: 'no_price',
      headline_price_nis: null,
      active_reports_count: 0,
      price_formatted_he: 'טרם דווח מחיר',
    };

    render(
      <DaycareListTable
        items={[SAMPLE_ITEM, subsidizedNoPriceItem]}
        selectedId={SAMPLE_ITEM.id}
        hoveredId={null}
        cityMedianPriceNis={5400}
        onSelectId={onSelectId}
        onHoverId={vi.fn()}
        onOpenFullProfile={onOpenFullProfile}
        onReportForDaycare={onReport}
        onFlagErrorForDaycare={onFlagError}
        onExportExcel={onExportExcel}
      />
    );

    // Updated summary bar text (count removed since total-tag already shows it)
    expect(screen.queryByText(/נמצאו/)).not.toBeInTheDocument();
    expect(screen.getByText(/חציון מחיר באזור:/)).toHaveTextContent(
      'חציון מחיר באזור: ₪5,400'
    );

    // 4 clean content columns (no separate "סבסוד" column, renamed to "שם וכתובת")
    expect(screen.getByText('שם וכתובת')).toBeInTheDocument();
    expect(screen.queryByText('שם מזהה ויישוב')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('columnheader', { name: 'סבסוד' })
    ).not.toBeInTheDocument();

    // Compact numeric age ranges & concise prices + subsidy badge
    expect(screen.getByText('1–2')).toBeInTheDocument();
    expect(screen.getByText('0–3')).toBeInTheDocument();
    expect(screen.getByText('₪5,600')).toBeInTheDocument();
    expect(screen.getByText('✓ 4 דיווחים')).toBeInTheDocument();
    expect(screen.getByText('טרם דווח')).toBeInTheDocument();
    expect(screen.getByText('מסובסד')).toBeInTheDocument();
    expect(screen.getByText('⚠️ עיצום כספי')).toBeInTheDocument();

    // Direct 1-click flow: clicking a row selects it AND immediately opens full profile
    fireEvent.click(screen.getByText('מעון כוכב הצפון'));
    expect(onSelectId).toHaveBeenCalledWith(SAMPLE_ITEM.id);
    expect(onOpenFullProfile).toHaveBeenCalledWith(SAMPLE_ITEM);
    // Inline expandable row is no longer mounted by default (kept in LegacyInlineDaycareCard)
    expect(screen.queryByRole('button', { name: /כרטיס גן מלא/ })).toBeNull();

    const exportBtn = screen.getByRole('button', { name: /ייצוא.*אקסל/ });
    expect(exportBtn).toHaveTextContent('ייצוא לאקסל');
    expect(exportBtn).not.toHaveTextContent(/CSV/i);
    fireEvent.click(exportBtn);
    expect(onExportExcel).toHaveBeenCalledTimes(1);
  });

  it('paginates large daycare lists with 20/50/100 page-size selector and next/prev buttons', () => {
    const manyItems = Array.from({ length: 65 }, (_, idx) => ({
      ...SAMPLE_ITEM,
      id: `dc-${idx + 1}`,
      name: `גן מספר ${idx + 1}`,
    }));

    render(
      <DaycareListTable
        items={manyItems}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={5400}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );

    // Default page size = 50 -> page 1 shows item 1..50, not 51
    expect(screen.getByText('גן מספר 1')).toBeInTheDocument();
    expect(screen.queryByText('גן מספר 51')).not.toBeInTheDocument();
    expect(screen.getByText(/עמוד 1 \/ 2/)).toBeInTheDocument();

    // Click Next -> shows item 51..65
    fireEvent.click(screen.getByRole('button', { name: 'הבא' }));
    expect(screen.getByText('גן מספר 51')).toBeInTheDocument();
    expect(screen.queryByText('גן מספר 1')).not.toBeInTheDocument();

    // Change page size to 10 -> resets to page 1 with 7 total pages
    fireEvent.change(screen.getByLabelText('מספר מסגרות בדף'), {
      target: { value: '10' },
    });
    expect(screen.getByText(/עמוד 1 \/ 7/)).toBeInTheDocument();
    expect(screen.getByText('גן מספר 1')).toBeInTheDocument();
    expect(screen.queryByText('גן מספר 11')).not.toBeInTheDocument();

    // Change page size to 20 -> resets to page 1 with 4 total pages
    fireEvent.change(screen.getByLabelText('מספר מסגרות בדף'), {
      target: { value: '20' },
    });
    expect(screen.getByText(/עמוד 1 \/ 4/)).toBeInTheDocument();
    expect(screen.getByText('גן מספר 1')).toBeInTheDocument();
    expect(screen.queryByText('גן מספר 21')).not.toBeInTheDocument();
  });

  it('sorts institutions in Hebrew alphabetical order', () => {
    const unsorted = [
      { ...SAMPLE_ITEM, id: 'z1', name: 'גן תמר' },
      { ...SAMPLE_ITEM, id: 'a1', name: 'גן אגוז' },
      { ...SAMPLE_ITEM, id: 'm1', name: 'גן מרגלית' },
    ];
    render(
      <DaycareListTable
        items={unsorted}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={5400}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );
    const renderedNames = Array.from(
      document.querySelectorAll('.table-name-row strong')
    ).map((el) => el.textContent);
    expect(renderedNames).toEqual(['גן אגוז', 'גן מרגלית', 'גן תמר']);
  });

  it('groups autocomplete suggestions by symbol, address/city, and daycare name, and triggers free-address search on Enter', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          suggestions: [
            {
              kind: 'address',
              id: 'addr:1',
              label_he: 'דיזנגוף 100, תל אביב - יפו',
              sublabel_he: 'איתור כתובת וגנים מסביב',
              city_code: 5000,
              lat: 32.08,
              lng: 34.775,
            },
            {
              kind: 'daycare',
              matched_by: 'name',
              id: 'dc-1',
              label_he: 'גן דיזנגוף',
              sublabel_he: 'דיזנגוף 50, תל אביב - יפו',
              city_code: 5000,
              lat: 32.078,
              lng: 34.774,
            },
            {
              kind: 'daycare',
              matched_by: 'symbol',
              id: 'dc-2',
              label_he: 'מעון סמל 10050',
              sublabel_he: 'סמל חינוך 10050 · תל אביב - יפו',
              city_code: 5000,
              lat: 32.079,
              lng: 34.776,
            },
          ],
        }),
        { status: 200 }
      )
    );

    const onSearchFreeAddress = vi.fn();
    const onSelectAutocompleteSuggestion = vi.fn();
    const onAddressRadiusChange = vi.fn();
    render(
      <FiltersBar
        filters={{
          searchTerm: 'דיזנגוף 100',
          ageGroups: [],
          licensing: [],
          subsidy: [],
          features: [],
        }}
        colorMode="relative_price"
        onColorModeChange={vi.fn()}
        onFiltersChange={vi.fn()}
        onSelectAutocompleteSuggestion={onSelectAutocompleteSuggestion}
        onSearchFreeAddress={onSearchFreeAddress}
        addressFilter={{
          label: 'דיזנגוף 100, תל אביב - יפו',
          radiusMeters: 1000,
          nearbyCount: 14,
        }}
        onAddressRadiusChange={onAddressRadiusChange}
        onClearAddressFilter={vi.fn()}
      />
    );

    const input = screen.getByLabelText('חיפוש לפי עיר, רחוב או שם המסגרת');
    fireEvent.focus(input);

    expect(await screen.findByText('📍 כתובות ויישובים')).toBeInTheDocument();
    expect(screen.getByText('🏫 מסגרות חינוך')).toBeInTheDocument();
    expect(screen.getByText('🔢 סמל מוסד / מעון')).toBeInTheDocument();
    expect(screen.queryByText(/אתר כתובת במפה/)).not.toBeInTheDocument();
    expect(screen.queryByText(/איתור כתובת וגנים מסביב/)).not.toBeInTheDocument();
    expect(document.querySelector('mark')).toBeNull();

    // ניווט בחיצים: ArrowDown בוחר פריט ראשון (סמל), ArrowLeft עובר לקטגוריה הבאה (כתובות), Enter בוחר אותו
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'ArrowLeft' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelectAutocompleteSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'address',
        label_he: 'דיזנגוף 100, תל אביב - יפו',
      })
    );

    // בורר הרדיוס נפתח כ-Dropdown קומפקטי עם עריכה חופשית ומעבר בין מטרים לק״מ
    const radiusBtn = screen.getByRole('button', {
      name: /רדיוס: 1 ק״מ \(14 גנים\)/,
    });
    fireEvent.click(radiusBtn);
    fireEvent.click(screen.getByRole('button', { name: '2 ק״מ' }));
    expect(onAddressRadiusChange).toHaveBeenCalledWith(2000);

    fireEvent.click(screen.getByRole('button', { name: 'מטרים' }));
    fireEvent.change(screen.getByLabelText('ערך רדיוס'), {
      target: { value: '750' },
    });
    expect(onAddressRadiusChange).toHaveBeenCalledWith(750);

    // פילטר מחיר נפרד עם סליידר מינימום ומקסימום
    fireEvent.click(screen.getByRole('button', { name: /^מחיר/ }));
    expect(screen.getByLabelText('סליידר מחיר מינימום')).toBeInTheDocument();
    expect(screen.getByLabelText('סליידר מחיר מקסימום')).toBeInTheDocument();

    // פילטר מאפיינים נפרד הכולל הזנה וללא עיצומים
    fireEvent.click(screen.getByRole('button', { name: /^מאפיינים/ }));
    expect(screen.getByText('כולל הזנה (ארוחות)')).toBeInTheDocument();
    expect(
      screen.getByText('ללא עיצומים כספיים וצווי סגירה')
    ).toBeInTheDocument();
    expect(screen.getByText('קיימות מצלמות (גילאי 0–3)')).toBeInTheDocument();

    // Enter ללא פריט מסומן שולח חיפוש כתובת חופשית
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearchFreeAddress).toHaveBeenCalledWith('דיזנגוף 100');

    fetchMock.mockRestore();
  });

  it('shows a loading indicator and skeleton rows while initial daycares are loading, and empty message once loaded', () => {
    const { rerender } = render(
      <DaycareListTable
        items={[]}
        isLoading={true}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={null}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );

    expect(screen.getByText('טוען את מאגר המסגרות...')).toBeInTheDocument();
    expect(screen.getByText('טוען...')).toBeInTheDocument();
    expect(document.querySelectorAll('.skeleton-row').length).toBe(6);
    expect(
      screen.queryByText('לא נמצאו מסגרות תואמות לסינון הנוכחי.')
    ).not.toBeInTheDocument();

    rerender(
      <DaycareListTable
        items={[]}
        isLoading={false}
        selectedId={null}
        hoveredId={null}
        cityMedianPriceNis={null}
        onSelectId={vi.fn()}
        onHoverId={vi.fn()}
        onOpenFullProfile={vi.fn()}
        onReportForDaycare={vi.fn()}
        onFlagErrorForDaycare={vi.fn()}
        onExportExcel={vi.fn()}
      />
    );

    expect(
      screen.queryByText('טוען את מאגר המסגרות...')
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('לא נמצאו מסגרות תואמות לסינון הנוכחי.')
    ).toBeInTheDocument();
  });
});
