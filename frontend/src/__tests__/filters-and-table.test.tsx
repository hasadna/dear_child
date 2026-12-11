import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  FiltersBar,
  ActiveFilters,
  kindBadgeLabel,
} from '../components/shell/FiltersBar';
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
    regulated_symbol_max_price_nis: 2866,
    annual_gap_11_months_nis: 32808,
    summary_he: 'פער שנתי.',
  },
  yoy_price_history: [],
  individual_reports: [],
  reliance_disclaimer_he: 'כתב ויתור.',
};

describe('Unified FiltersBar & In-Place Sortable DaycareListTable', () => {
  it('renders single-row search capsule with inline active target, active filter dot, and unified "חיפוש וסינון" modal', () => {
    const onFiltersChange = vi.fn();
    const onClearTarget = vi.fn();
    const filters: ActiveFilters = {
      searchTerm: '',
      ageGroups: ['1_2'],
      licensing: [],
      subsidy: [],
      features: [],
    };

    render(
      <FiltersBar
        filters={filters}
        activeTargetLabel="קרית השרון"
        onClearActiveTarget={onClearTarget}
        onFiltersChange={onFiltersChange}
        resultsCount={28}
      />
    );

    // היעד שנבחר מוצג בתוך שורת החיפוש עצמה (בלי שורת כתובת נפרדת) + כפתור ✕ לניקוי מהיר
    expect(screen.getByText('קרית השרון')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('ניקוי יעד החיפוש הפעיל'));
    expect(onClearTarget).toHaveBeenCalledTimes(1);

    // נקודה ירוקה מופיעה על אייקון הסינון כשיש פילטר פעיל (במקום שורת צ'יפים תופסת מקום)
    const filterBtn = screen.getByRole('button', {
      name: /פתיחת סינון מסגרות \(1 מסננים פעילים\)/,
    });
    expect(filterBtn.querySelector('.unified-filter-active-dot')).not.toBeNull();

    // לחיצה על אייקון הפילטר פותחת את חלונית "חיפוש וסינון" המאוחדת
    fireEvent.click(filterBtn);
    const dialog = screen.getByRole('dialog', { name: 'חיפוש וסינון' });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent('לתוצאות החיפוש (28)');

    // 2 קטגוריות אב ברורות בגילאים (0–3 ו-3–6)
    expect(dialog).toHaveTextContent('גילאי 0–3 (מעונות ופעוטונים)');
    expect(dialog).toHaveTextContent('גילאי 3–6 (גני ילדים)');

    // בחירת גיל מתוך קפסולות המספרים הקצרות מעדכנת את הפילטרים
    fireEvent.click(screen.getByRole('button', { name: /0–1/ }));
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({ ageGroups: ['1_2', '0_1'] })
    );

    // כפתור איפוס בתחתית הצפה מנקה את כל הפילטרים והיעד
    fireEvent.click(screen.getByRole('button', { name: 'איפוס' }));
    expect(onFiltersChange).toHaveBeenCalledWith(
      expect.objectContaining({
        searchTerm: '',
        ageGroups: [],
        licensing: [],
        subsidy: [],
        features: [],
      })
    );

    // סגירה באמצעות Esc
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'חיפוש וסינון' })).toBeNull();
  });

  it('focuses search input when clicking search text area vs scrolling to filters when clicking filter icon', () => {
    render(
      <FiltersBar
        filters={{
          searchTerm: '',
          ageGroups: [],
          licensing: [],
          subsidy: [],
          features: [],
        }}
        onFiltersChange={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /פתיחת חיפוש כתובת, יישוב, שם גן או סמל מוסד/,
      })
    );
    expect(screen.getByRole('dialog', { name: 'חיפוש וסינון' })).toBeInTheDocument();
    expect(
      screen.getByLabelText('חיפוש כתובת, יישוב, שם גן או סמל מוסד')
    ).toBeInTheDocument();
  });

  it('distinguishes עיר / יישוב, שכונה, רחוב, כתובת, מוסד, and סמל מוסד badges and unlocks compare with 1 saved daycare', () => {
    expect(
      kindBadgeLabel({
        kind: 'city',
        label_he: 'נתניה',
        sublabel_he: 'יישוב',
        city_code: 7400,
        lat: null,
        lon: null,
      })
    ).toBe('עיר / יישוב');
    expect(
      kindBadgeLabel({
        kind: 'neighborhood',
        label_he: 'קרית השרון, נתניה',
        sublabel_he: 'שכונה בנתניה',
        city_code: 7400,
        lat: null,
        lon: null,
      })
    ).toBe('שכונה');
    expect(
      kindBadgeLabel({
        kind: 'street',
        label_he: 'ארלוזורוב, תל אביב - יפו',
        sublabel_he: 'רחוב',
        city_code: 5000,
        lat: null,
        lon: null,
      })
    ).toBe('רחוב');
    expect(
      kindBadgeLabel({
        kind: 'address',
        label_he: 'ארלוזורוב 42, תל אביב - יפו',
        sublabel_he: 'כתובת מדויקת',
        city_code: 5000,
        lat: null,
        lon: null,
      })
    ).toBe('כתובת');
    expect(
      kindBadgeLabel({
        kind: 'daycare',
        label_he: 'מעון כוכב הצפון',
        sublabel_he: 'מוסד',
        city_code: 5000,
        lat: null,
        lon: null,
        matched_by: 'symbol',
      })
    ).toBe('סמל מוסד');

    const onOpenCompare = vi.fn();
    render(
      <FiltersBar
        filters={{
          searchTerm: '',
          ageGroups: [],
          licensing: [],
          subsidy: [],
          features: [],
        }}
        onFiltersChange={vi.fn()}
        savedCount={1}
        onOpenCompare={onOpenCompare}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /שמורים והשוואה \(1\)/ }));
    const compareItem = screen.getByRole('menuitem', {
      name: /השוואת מסגרות/,
    });
    expect(compareItem).not.toBeDisabled();
    fireEvent.click(compareItem);
    expect(onOpenCompare).toHaveBeenCalledTimes(1);
  });

  it('merges contiguous and non-contiguous age groups into compact numeric ranges', () => {
    expect(formatCompactAgeRange(['0_1', '1_2', '2_3'])).toBe('0–3');
    expect(formatCompactAgeRange(['0_1', '1_2', '2_3', '3_6'])).toBe('0–6');
    expect(formatCompactAgeRange(['1_2', '3_6'])).toBe('1–2, 3–6');
    expect(formatCompactAgeRange(['0_3_mixed'])).toBe('0–3');
    expect(formatCompactAgeRange(['3_6'])).toBe('3–6');
  });

  it('renders DaycareListTable with in-place column header sorting (no standalone sort/excel buttons) and hides empty median bar', () => {
    const onSelectId = vi.fn();
    const onOpenFullProfile = vi.fn();
    const onSortModeChange = vi.fn();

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

    const { rerender } = render(
      <DaycareListTable
        items={[SAMPLE_ITEM, subsidizedNoPriceItem]}
        selectedId={SAMPLE_ITEM.id}
        hoveredId={null}
        cityMedianPriceNis={5400}
        sortMode="name_asc"
        onSortModeChange={onSortModeChange}
        onSelectId={onSelectId}
        onHoverId={vi.fn()}
        onOpenFullProfile={onOpenFullProfile}
      />
    );

    expect(screen.getByText(/חציון מחיר באזור:/)).toHaveTextContent(
      'חציון מחיר באזור: ₪5,400'
    );
    // אין כפתור מיון נפרד או אקסל מעל הטבלה — המיון הוא in-place בכותרות העמודות
    expect(screen.queryByLabelText('מיון רשימת המסגרות')).toBeNull();
    expect(screen.queryByRole('button', { name: /ייצוא.*אקסל/ })).toBeNull();

    // לחיצה על כותרת עמודת המחיר ממיינת לפי מחיר עולה, ולחיצה נוספת הופכת למחיר יורד
    fireEvent.click(screen.getByRole('button', { name: 'מיון לפי מחיר חודשי' }));
    expect(onSortModeChange).toHaveBeenCalledWith('price_asc');

    rerender(
      <DaycareListTable
        items={[SAMPLE_ITEM, subsidizedNoPriceItem]}
        selectedId={SAMPLE_ITEM.id}
        hoveredId={null}
        cityMedianPriceNis={null}
        sortMode="price_asc"
        onSortModeChange={onSortModeChange}
        onSelectId={onSelectId}
        onHoverId={vi.fn()}
        onOpenFullProfile={onOpenFullProfile}
      />
    );
    // כשאין חציון מחיר באזור, שורת החציון מוסתרת כדי לחסוך מקום אנכי
    expect(screen.queryByText(/חציון מחיר באזור:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'מיון לפי מחיר חודשי' }));
    expect(onSortModeChange).toHaveBeenCalledWith('price_desc');

    // לחיצה על שורה פותחת ישירות את כרטיס הגן המלא
    fireEvent.click(screen.getByText('מעון כוכב הצפון'));
    expect(onSelectId).toHaveBeenCalledWith(SAMPLE_ITEM.id);
    expect(onOpenFullProfile).toHaveBeenCalledWith(SAMPLE_ITEM);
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
      />
    );

    expect(screen.getByText('גן מספר 1')).toBeInTheDocument();
    expect(screen.queryByText('גן מספר 51')).not.toBeInTheDocument();
    expect(screen.getByText(/עמוד 1 \/ 2/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'הבא' }));
    expect(screen.getByText('גן מספר 51')).toBeInTheDocument();
    expect(screen.queryByText('גן מספר 1')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('מספר מסגרות בדף'), {
      target: { value: '10' },
    });
    expect(screen.getByText(/עמוד 1 \/ 7/)).toBeInTheDocument();
  });

  it('sorts institutions in Hebrew alphabetical order and reverses on second click', () => {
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
      />
    );
    const getNames = () =>
      Array.from(document.querySelectorAll('.table-name-row strong')).map(
        (el) => el.textContent
      );
    expect(getNames()).toEqual(['גן אגוז', 'גן מרגלית', 'גן תמר']);

    fireEvent.click(screen.getByRole('button', { name: 'מיון לפי שם המסגרת' }));
    expect(getNames()).toEqual(['גן תמר', 'גן מרגלית', 'גן אגוז']);
  });

  it('shows autocomplete suggestions inside unified modal and triggers free-address search on Enter', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          suggestions: [
            {
              kind: 'street',
              label_he: 'דיזנגוף 100, תל אביב - יפו',
              sublabel_he: 'תל אביב - יפו',
              city_code: 5000,
              city_name_he: 'תל אביב - יפו',
              lat: 32.08,
              lng: 34.775,
            },
            {
              kind: 'daycare',
              daycare_id: 'dc-1',
              label_he: 'גן דיזנגוף',
              sublabel_he: 'דיזנגוף 50, תל אביב - יפו',
              city_code: 5000,
              city_name_he: 'תל אביב - יפו',
              lat: 32.078,
              lng: 34.774,
            },
          ],
        }),
        { status: 200 }
      )
    );

    const onSearchFreeAddress = vi.fn();
    const onSelectAutocompleteSuggestion = vi.fn();
    render(
      <FiltersBar
        filters={{
          searchTerm: '',
          ageGroups: [],
          licensing: [],
          subsidy: [],
          features: [],
        }}
        onFiltersChange={vi.fn()}
        onSelectAutocompleteSuggestion={onSelectAutocompleteSuggestion}
        onSearchFreeAddress={onSearchFreeAddress}
      />
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: /פתיחת חיפוש כתובת, יישוב, שם גן או סמל מוסד/,
      })
    );
    const input = screen.getByLabelText(
      'חיפוש כתובת, יישוב, שם גן או סמל מוסד'
    );
    fireEvent.change(input, { target: { value: 'דיזנגוף' } });

    const option = await screen.findByText('גן דיזנגוף');
    fireEvent.click(option);
    expect(onSelectAutocompleteSuggestion).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'daycare',
        label_he: 'גן דיזנגוף',
      })
    );

    // Reopen and submit free-text address without suggestions
    fireEvent.click(
      screen.getByRole('button', {
        name: /פתיחת חיפוש כתובת, יישוב, שם גן או סמל מוסד/,
      })
    );
    const input2 = screen.getByLabelText(
      'חיפוש כתובת, יישוב, שם גן או סמל מוסד'
    );
    fireEvent.change(input2, { target: { value: 'הרצל 12 חיפה' } });
    fireEvent.submit(input2.closest('form')!);
    expect(onSearchFreeAddress).toHaveBeenCalledWith('הרצל 12 חיפה');

    fetchMock.mockRestore();
  });

  it('shows loading indicator and skeleton rows while initial daycares are loading, and empty message once loaded', () => {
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
      />
    );

    expect(screen.getByText('טוען את מאגר המסגרות...')).toBeInTheDocument();
    expect(document.querySelectorAll('.skeleton-row').length).toBe(6);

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
