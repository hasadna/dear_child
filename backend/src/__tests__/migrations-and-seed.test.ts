import { describe, expect, it } from 'vitest';
import { loadMigrationFiles } from '../db/migrate.js';
import {
  BASELINE_ISRAEL_CITIES,
  BASELINE_REGULATED_BENCHMARKS,
  buildDaycareRegulatedBenchmarkInfo,
  normalizeCityName,
  normalizeStreetName,
} from '../db/seed-dictionaries.js';
import {
  checkBenchmarkFreshness,
  evaluateGovIlTuitionHtml,
} from '../etl/benchmark-verifier.js';
import { getActiveSchoolYear } from '../utils/school-years.js';

describe('Dear Child Database Schema & Migrations (Part 4.2)', () => {
  it('loads all 11 SQL migrations in lexical order with valid SHA-256 checksums', () => {
    const migrations = loadMigrationFiles();
    expect(migrations).toHaveLength(11);
    expect(migrations.map((m) => m.version)).toEqual([
      '001_extensions_roles_and_enums',
      '002_geodictionaries_and_regulated_benchmarks',
      '003_daycares_and_external_sources',
      '004_app_private_nullifiers_and_blind_functions',
      '005_public_views_and_benchmark_functions',
      '006_expand_price_range_and_withdraw_age_group',
      '007_geocode_cache_and_etl_runs',
      '008_dedup_and_data_integrity',
      '009_site_feedback',
      '010_geocode_bounds_and_geojson',
      '011_neighborhoods_and_geocode_kind',
    ]);

    const forbiddenBrandA = ['taf', 'map'].join('');
    const forbiddenBrandB = ['mapat', 'hataf'].join('');
    for (const m of migrations) {
      expect(m.checksum).toMatch(/^[a-f0-9]{64}$/);
      expect(m.sql.length).toBeGreaterThan(500);
      // Enforce independent naming rule: zero mentions of external brand identifiers in SQL
      expect(m.sql.toLowerCase()).not.toContain(forbiddenBrandA);
      expect(m.sql.toLowerCase()).not.toContain(forbiddenBrandB);
    }

    const migration006 = migrations[5].sql;
    expect(migration006).toContain('BETWEEN 0 AND 50000');
    expect(migration006).toContain('p_age_group');

    const migration008 = migrations[7].sql;
    expect(migration008).toContain('uq_daycares_active_moe_symbol');
    expect(migration008).toContain('uq_daycares_active_mol_symbol');
    expect(migration008).toContain('uq_daycares_active_welfare_symbol');
    expect(migration008).toContain('municipal_tzaharon');
    expect(migration008).toContain('real_city_centers');
  });

  it('enforces all D-34 and D-38 security, privacy, and aggregation guardrails in DDL', () => {
    const migrations = loadMigrationFiles();
    const combinedSql = migrations.map((m) => m.sql).join('\n');

    // 1. Role separation & app_private isolation
    expect(combinedSql).toContain(
      'REVOKE ALL ON SCHEMA app_private FROM app_public_ro'
    );

    // 2. GetMeonot ID leak constraint (corporations starting with 5 only)
    expect(combinedSql).toContain("operator_corp_id ~ '^5[0-9]{8}$'");

    // 3. ETL protection: ON DELETE RESTRICT & is_active_in_registry (D-38)
    expect(combinedSql).toContain(
      'REFERENCES public.daycares(daycare_id) ON DELETE RESTRICT'
    );
    expect(combinedSql).toContain('is_active_in_registry');

    // 4. Multi-age Blind Upsert & mandatory axes check (D-38)
    expect(combinedSql).toContain(
      'CONSTRAINT uq_dedup_token_age_group UNIQUE (dedup_token, age_group)'
    );
    expect(combinedSql).toContain('CONSTRAINT chk_live_report_mandatory_axes');

    // 5. Blind Upsert, Blind Withdraw & Annual Nullifier Wipe functions
    expect(combinedSql).toContain(
      'CREATE OR REPLACE FUNCTION app_private.submit_parent_report_blind_upsert'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE FUNCTION app_private.withdraw_parent_report_blind'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE FUNCTION app_private.wipe_school_year_nullifiers'
    );

    // 6. Real-time public views & multi-age pin collapse (D-30, D-31, D-38)
    expect(combinedSql).toContain(
      'CREATE OR REPLACE VIEW public.daycare_tuition_reports'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE VIEW public.daycare_price_aggregates'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE VIEW public.daycare_year_summary'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE VIEW public.daycare_price_history_yoy'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE FUNCTION public.get_daycare_benchmarks'
    );
    expect(combinedSql).toContain(
      'CREATE OR REPLACE FUNCTION public.get_sanity_check_reference_median'
    );
  });

  it('normalizes Hebrew city and street names for pg_trgm search and validates baseline seeds', () => {
    expect(normalizeCityName('תל אביב - יפו')).toBe('תל אביב יפו');
    expect(normalizeCityName('מודיעין-מכבים-רעות')).toBe('מודיעין מכבים רעות');
    expect(normalizeStreetName('רחוב ארלוזורוב')).toBe('ארלוזורוב');
    expect(normalizeStreetName("שד' רוטשילד")).toBe('רוטשילד');

    expect(BASELINE_ISRAEL_CITIES.length).toBeGreaterThanOrEqual(25);
    const tlv = BASELINE_ISRAEL_CITIES.find((c) => c.cityCode === 5000);
    expect(tlv?.cityNameHe).toBe('תל אביב - יפו');
    expect(tlv?.socioEconomicCluster).toBe(8);

    expect(BASELINE_REGULATED_BENCHMARKS.length).toBeGreaterThanOrEqual(12);
    const symbol2027Infant = BASELINE_REGULATED_BENCHMARKS.find(
      (b) =>
        b.schoolYear === 2027 &&
        b.frameworkTrack === 'symbol_regulated' &&
        b.ageGroup === '0_1'
    );
    const symbol2027Toddler = BASELINE_REGULATED_BENCHMARKS.find(
      (b) =>
        b.schoolYear === 2027 &&
        b.frameworkTrack === 'symbol_regulated' &&
        b.ageGroup === '1_2'
    );
    const symbol2027Older = BASELINE_REGULATED_BENCHMARKS.find(
      (b) =>
        b.schoolYear === 2027 &&
        b.frameworkTrack === 'symbol_regulated' &&
        b.ageGroup === '2_3'
    );
    expect(symbol2027Infant?.monthlyMaxPriceNis).toBe(3701);
    expect(symbol2027Toddler?.monthlyMaxPriceNis).toBe(2866);
    expect(symbol2027Older?.monthlyMaxPriceNis).toBe(2511);
  });

  it('אימות אוטומטי לתעריפי מעון סמל וצהרוני ניצנים (G-06): תקינות שנתית, זיהוי שינוי ב-gov.il ובניית אובייקט להצגה', () => {
    const activeYear = getActiveSchoolYear();
    const freshnessNow = checkBenchmarkFreshness(new Date('2026-12-11T10:00:00Z'));
    expect(freshnessNow.active_school_year).toBe(activeYear);
    expect(freshnessNow.status).toBe('ok');
    expect(freshnessNow.needs_attention).toBe(false);
    expect(freshnessNow.stored_symbol_tiers['0_1']).toBeGreaterThan(
      freshnessNow.stored_symbol_tiers['1_2']
    );
    expect(freshnessNow.stored_symbol_tiers['1_2']).toBeGreaterThanOrEqual(
      freshnessNow.stored_symbol_tiers['2_3']
    );

    // התראה יזומה בקיץ (יוני 2027) כאשר תעריפי תשפ"ח (2028) טרם הוזנו
    const summerWarn = checkBenchmarkFreshness(new Date('2027-06-15T10:00:00Z'));
    expect(summerWarn.status).toBe('upcoming_year_missing');
    expect(summerWarn.needs_attention).toBe(true);

    // בדיקת ניתוח HTML של gov.il: התאמה מלאה -> ok
    const okHtml = '<html><body>שכר לימוד במעונות יום תשפ"ז: תינוק 3,701 ₪, פעוט 2,866 ₪, בוגר 2,511 ₪</body></html>';
    const evalOk = evaluateGovIlTuitionHtml(okHtml, freshnessNow);
    expect(evalOk.status).toBe('ok');
    expect(evalOk.detected_on_gov_il?.matched_stored_numbers).toBe(true);

    // פרסום שנת לימודים חדשה תשפ"ח -> drift_detected
    const newYearHtml = '<html><body>שכר לימוד במעונות יום תשפ"ח: 3,850 ₪</body></html>';
    const evalNewYear = evaluateGovIlTuitionHtml(newYearHtml, freshnessNow);
    expect(evalNewYear.status).toBe('drift_detected');
    expect(evalNewYear.needs_attention).toBe(true);
    expect(evalNewYear.detected_on_gov_il?.newer_year_detected_he).toBe('תשפ"ח');

    // בניית אובייקט תצוגה למעון סמל, לגן עירייה ולגן פרטי
    const symbolBench = buildDaycareRegulatedBenchmarkInfo({
      schoolYear: 2027,
      isSubsidizedSymbol: true,
      primaryTrack: 'symbol_regulated',
      licensingRegime: 'moe_0_3',
      socioEconomicCluster: 8,
    });
    expect(symbolBench?.kind).toBe('symbol_regulated');
    expect(symbolBench?.symbol_tiers?.map((t) => t.monthly_max_nis)).toEqual([
      3701, 2866, 2511,
    ]);

    const munBench = buildDaycareRegulatedBenchmarkInfo({
      schoolYear: 2027,
      isSubsidizedSymbol: false,
      primaryTrack: 'municipal_tzaharon',
      licensingRegime: 'moe_3_6_official',
      socioEconomicCluster: 2,
    });
    expect(munBench?.kind).toBe('municipal_kindergarten');
    expect(munBench?.municipal_info?.tzaharon_range_he).toContain('50–130');

    const privateBench = buildDaycareRegulatedBenchmarkInfo({
      schoolYear: 2027,
      isSubsidizedSymbol: false,
      primaryTrack: 'private_full_day',
      licensingRegime: 'moe_0_3',
      socioEconomicCluster: 8,
      targetAgeGroup: '1_2',
      targetPriceNis: 4866,
    });
    expect(privateBench?.kind).toBe('private_reference');
    expect(privateBench?.private_gap?.monthly_diff_nis).toBe(2000);
    expect(privateBench?.private_gap?.annual_diff_nis).toBe(24000);
  });
});
