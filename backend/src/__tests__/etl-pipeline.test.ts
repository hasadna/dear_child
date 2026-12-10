import { describe, expect, it } from 'vitest';
import {
  cleanSymbol,
  itmToWgs84,
  parseCsvRecords,
  splitStreetAndHouseNumber,
  trigramSimilarity,
} from '../etl/csv-utils.js';
import { processEtlBatchInMemory } from '../etl/run-sync.js';
import {
  checkDropSafetyThreshold,
  upsertMergedDaycaresToDb,
  validateEtlIntegrity,
} from '../etl/entity-resolution-engine.js';
import { parsePgAgeGroupsArray } from '../db/daycare-repository.js';
import {
  fetchCsvSafely,
  fetchMoEGetMeonotRecords,
  fetchMoESanctionsRecords,
  geocodeMissingAddressesCached,
} from '../etl/live-source-fetchers.js';
import {
  computeDeterministicFacilityId,
  isCodeOnlyDaycareName,
  parseOpenBudgetFacilityRow,
  parseWelfareFrameRow,
  registerDynamicCities,
  sanitizeDaycareDisplayName,
} from '../etl/official-sources-parsers.js';
import {
  parseSheetActivityHours,
  parseSheetIncludesFriday,
  parseSheetPriceNis,
} from '../etl/tlv-sheet-seed.js';

describe('Dear Child ETL Pipeline, Entity Resolution & TLV Sheet Seed (Part 4.3)', () => {
  it('parses RFC-4180 CSV with quoted multiline cells, escaped quotes, and converts ITM EPSG:2039 to WGS84', () => {
    const sampleCsv = `\uFEFFשם הגן,כתובת,פרטים נוספים
"גן ""כוכב"" הצפון","כרמיה 24 
(ליד רוטשילד)","שורה 1
שורה 2"`;

    const records = parseCsvRecords(sampleCsv);
    expect(records).toHaveLength(1);
    expect(records[0]['שם הגן']).toBe('גן "כוכב" הצפון');
    expect(splitStreetAndHouseNumber('ארלוזורוב 42, תל אביב - יפו')).toEqual({
      streetNameHe: 'ארלוזורוב',
      houseNumber: '42',
    });
    expect(cleanSymbol('46862.0')).toBe('46862');

    // ITM coordinates in Tel Aviv (Borochov 22: X=179009.88, Y=664335.05) -> ~32.07N, 34.77E
    const wgs = itmToWgs84(179009.88, 664335.05);
    expect(wgs).not.toBeNull();
    expect(wgs!.lat).toBeGreaterThan(32.05);
    expect(wgs!.lat).toBeLessThan(32.10);
    expect(wgs!.lng).toBeGreaterThan(34.76);
    expect(wgs!.lng).toBeLessThan(34.80);

    expect(trigramSimilarity('כוכב הצפון', 'כוכב הצפון')).toBe(1);
  });

  it('merges official sources across 3 tiers, filters individual IDs (D-23), and attaches official sanctions', () => {
    const moeGetMeonotCsv = `shnaT_LIMUDIM,shanA_IVRITH_ARUKA,semeL_MISGERET_IRGUNIT,sheM_MISGERET_IRGUNIT,semeL_MAON_KLKALA_MEHASAVA,owner_entity_type_inferred,semeL_BAALUT,sheM_BAALUT,teuR_STATUS_RISHUY,teuR_SHLAV_TIPUL,teuR_MIGZAR,codE_YISHUV_MISGERET,yishuV_MISGERET,codE_RECHOV_MISGERET,rechoV_MISGERET,mispaR_BAIT,kidomeT_TELEPHONE,telephonE_MAON,sheM_PRATI_MENAHEL,sheM_MISHPACHA_MENAHEL
2027,"תשפ""ז",11849,לומוס קידיס,,company,558500369,לומוס - קידס בע"מ,רישיון בתוקף,,יהודי,50005,תל אביב - יפו,904,דנין,6,050,6798027,פלונית,אלמונית
2027,"תשפ""ז",10558,גן שורש,,sole_proprietor_individual_id,034567891,אילנית פלונית,בתהליך רישוי,צו הפסקה מנהלי,יהודי,13516,מודיעין-מכבים-רעות,164,נץ החלב,1,052,8080850,פלונית,אלמונית`;

    const laborDaycaresCsv = `_id,סמל מעון,שם מעון,שנת לימוד,שנת לימוד עברי,קוד סוג מעון,תיאור סוג מעון,קוד מחוז,תיאור מחוז,תאריך פתיחה,תאריך קבלת סמל מעון,סמל ארגון,שם ארגון,ח.פ. ארגון,שם מנהל,קוד עיר,שם עיר,קוד רחוב,שם רחוב,מספר בית,מיקוד,מספר טלפון,תפוסת תינוקות,תפוסת פעוטות,תפוסת בוגרים
1,41092,אביב טי אל וי,2025,"תשפ""ה",0,מעון,4,תל אביב,2015-09-01,,772,"פ.ש.ר - העמותה לפיתוח שירותי רווחה (ע""ר)",580118032,פלונית,5000,תל אביב - יפו,1107,החשמונאים,96,0,03-9491131,34,28,36`;

    const tlvGisLayer925Csv = `"OBJECTID","id_esek","shimush","shem_rechov","ms_bayit","tr_hakama","sw_taun_rishui","shetach","x_coord","y_coord","date_import","shem_machzik_rashi","ms_mezahe_machzik_rashi"
"27","62","גני ילדים פרטיים","בורוכוב","22","1740787200000","0","156","179009.88","664335.05","29/10/2026 01:43:29","",""
"28","999","גני ילדים פרטיים","דנין","6","1740787200000","0","210","180100.00","665100.00","29/10/2026 01:43:29","לומוס - קידס בע""מ","558500369"`;

    const moeMirshamSanctionsCsv = `מס' סידורי,שם המעון המפר,שם בעלות המעון,כתובת המעון,תאריך הטלת העיצום,סכום העיצום שהוטל ₪,מהות ההפרה שבשלה הוטל העיצום
1,גן שורש,אילנית פלונית,נץ החלב 1 מודיעין-מכבים-רעות,2025-11-03 00:00:00,25000,הפעלת מעון יום בניגוד לתנאי הרישיון`;

    // TLV community sheet:
    // Row 1 ("גן אורלי", "בורוכוב 22") intersects with TLV GIS Layer 925 record id_esek=62 ("בורוכוב 22")!
    // Row 2 ("לומוס קידיס", "דנין 6") intersects with MoE GetMeonot symbol 11849 ("דנין 6")!
    // Row 3 ("גן דמיוני לא רשום", "רחוב לא קיים 999") does NOT intersect with any official record and must be skipped (D-28)!
    const tlvCommunitySheetCsv = `שם הגן,איזור בעיר,כתובת,איש קשר,חן,גן / משפחתון,גילאים,שעות הגן,שישי,מחיר ספטמבר 2024,מחיר ספטמבר 2025,מחיר ספטמבר 2026,כמות ילדים,פרטים נוספים
גן אורלי,,בורוכוב 22,אורלי,052-8419799,גן,1-3,08:00-16:00,בתשלום נפרד,,5700,5900,,טקסט חופשי שאסור לייבא
לומוס קידיס,,דנין 6,פלונית,050-6798027,גן,0-3,,כן,"5,000","5,600","5,800",20,עוד טקסט חופשי שאסור לייבא
גן דמיוני לא רשום,,רחוב לא קיים 999,משה,050-0000000,גן,1-3,07:30-16:30,כן,5000,5200,5500,15,לא מצטלב עם מאגר רשמי`;

    const { mergedDaycares, tlvSeedResult } = processEtlBatchInMemory({
      moeGetMeonotCsv,
      laborDaycaresCsv,
      tlvGisLayer925Csv,
      moeMirshamSanctionsCsv,
      tlvCommunitySheetCsv,
    });

    // Verify 4 unique official daycares (since "לומוס קידיס" at "דנין 6" in MoE and TLV GIS 925 merged into 1!)
    expect(mergedDaycares).toHaveLength(4);

    // 1. Check Lumos Kids merged MoE + TLV GIS 925
    const lumos = mergedDaycares.find((d) => d.moeSymbol === '11849');
    expect(lumos).toBeDefined();
    expect(lumos?.municipalGisId).toBe('TLV-925-999');
    expect(lumos?.operatorCorpId).toBe('558500369');
    expect(lumos?.externalSources).toHaveLength(2);

    // 2. Check Gan Shoresh: individual ID '034567891' dropped in memory, owner anonymized to 'עוסק יחיד', stop order & mirsham sanction attached!
    const shoresh = mergedDaycares.find((d) => d.moeSymbol === '10558');
    expect(shoresh).toBeDefined();
    expect(shoresh?.operatorCorpId).toBeNull();
    expect(shoresh?.operatorEntityName).toBe('עוסק יחיד');
    expect(shoresh?.hasActiveStopOrder).toBe(true);
    expect(shoresh?.licenseStatus).toBe('stop_order_active');
    expect(shoresh?.hasOfficialSanction).toBe(true);
    expect(shoresh?.officialSanctionText).toBe(
      'הפעלת מעון יום בניגוד לתנאי הרישיון'
    );

    // 3. Check Aviv TLV (Ministry of Labor subsidized daycare capacity = 34 + 28 + 36 = 98)
    const aviv = mergedDaycares.find((d) => d.molSymbol === '41092');
    expect(aviv).toBeDefined();
    expect(aviv?.isSubsidizedSymbol).toBe(true);
    expect(aviv?.officialCapacity).toBe(98);

    // 4. Check TLV Community Sheet Intersection (D-28, D-30, D-38):
    // Only 2 daycares matched (Gan Orly -> 2 years 2026,2027; Lumos -> 3 years 2025,2026,2027 = 5 total rows), and 1 unmatched row was skipped!
    expect(tlvSeedResult.matchedDaycaresCount).toBe(2);
    expect(tlvSeedResult.skippedUnmatchedRowsCount).toBe(1);
    expect(tlvSeedResult.matchedSubmissions).toHaveLength(5);

    // Check D-38 transparency rule: Lumos had empty hours in sheet -> hoursSunThuStart & hoursSunThuEnd are NULL (not invented!)
    const lumos2027 = tlvSeedResult.matchedSubmissions.find(
      (s) => s.targetDaycare.moeSymbol === '11849' && s.schoolYear === 2027
    );
    expect(lumos2027?.monthlyListPriceNis).toBe(5800);
    expect(lumos2027?.hoursSunThuStart).toBeNull();
    expect(lumos2027?.hoursSunThuEnd).toBeNull();
    expect(lumos2027?.includesFriday).toBe(true);
    expect(lumos2027?.includesNutrition).toBeNull();

    // Check Gan Orly hours ('08:00-16:00') & Friday ('בתשלום נפרד' -> false)
    const orly2027 = tlvSeedResult.matchedSubmissions.find(
      (s) =>
        s.targetDaycare.municipalGisId === 'TLV-925-62' && s.schoolYear === 2027
    );
    expect(orly2027?.monthlyListPriceNis).toBe(5900);
    expect(orly2027?.hoursSunThuStart).toBe('08:00');
    expect(orly2027?.hoursSunThuEnd).toBe('16:00');
    expect(orly2027?.includesFriday).toBe(false);
  });

  it('validates helper functions for TLV sheet prices, hours, and Friday flags', () => {
    expect(parseSheetPriceNis('"5,800"')).toBe(5800);
    expect(parseSheetPriceNis('כנראה 6000')).toBeNull();
    expect(parseSheetPriceNis('200')).toBeNull();
    expect(parseSheetActivityHours('7:45-16:30')).toEqual({
      start: '07:45',
      end: '16:30',
    });
    expect(parseSheetActivityHours('')).toEqual({ start: null, end: null });
    expect(parseSheetIncludesFriday('בתוספת של 500 ₪')).toBe(false);
    expect(parseSheetIncludesFriday('שישי לסירוגין')).toBe(true);
    expect(parseSheetIncludesFriday('')).toBeNull();
    expect(sanitizeDaycareDisplayName('01-ישועות יעקב')).toBe('ישועות יעקב');
    expect(sanitizeDaycareDisplayName('"בסמת אמל"-מעון יום')).toBe(
      'בסמת אמל"-מעון יום'
    );
    expect(sanitizeDaycareDisplayName('(סולם (חינוך מיוחד')).toBe(
      'סולם (חינוך מיוחד)'
    );
    expect(sanitizeDaycareDisplayName('(אלפרדוס (2')).toBe('אלפרדוס (2)');
    expect(sanitizeDaycareDisplayName(')גן טיפולי )9')).toBe('גן טיפולי (9)');
    expect(sanitizeDaycareDisplayName('(01 -רוזרי (ורדיה')).toBe(
      'רוזרי (ורדיה)'
    );
    expect(sanitizeDaycareDisplayName('(10 -מכינה לתת (2')).toBe(
      'מכינה לתת (2)'
    );
    expect(sanitizeDaycareDisplayName('07 אהלי תפארת משה')).toBe(
      'אהלי תפארת משה'
    );
    expect(sanitizeDaycareDisplayName('100 אצטרובל')).toBe('אצטרובל');
    expect(sanitizeDaycareDisplayName('103_קשת')).toBe('קשת');
    expect(sanitizeDaycareDisplayName('111_נרקיס')).toBe('נרקיס');
    expect(sanitizeDaycareDisplayName('#NAME?')).toBe('מסגרת חינוך');
    expect(sanitizeDaycareDisplayName('002')).toBe('גן 002');
    expect(sanitizeDaycareDisplayName('5א נשר')).toBe('נשר');
    expect(sanitizeDaycareDisplayName('27ב- רונית')).toBe('רונית');
    expect(sanitizeDaycareDisplayName('9ית צפאפא')).toBe('בית צפאפא');
  });

  it('parses OpenBudget all-facilities JSON layers, welfare frames (filtering noise), live MoE JSON & deterministic sanctions', () => {
    registerDynamicCities([
      { cityCode: 6700, cityNameHe: 'טבריה', lat: 32.7922, lng: 35.5312 },
    ]);

    const obudgetCsv = `_id,formatted_address,city,geocode_source,geocode_suspicious,lat,lng,official,facility_kind
moe-10393,"משה שפירא 36, טבריה",טבריה,govmap,,32.7800,35.5064,"[{""name"":""א רחמים פעוטון"",""symbol"":""10393"",""mol_symbol"":""mol-13993"",""owner"":""א.רחמים פעוטון"",""license_status"":""רישיון בתוקף"",""city"":""טבריה"",""address"":""שפירא משה 36, טבריה"",""phone"":""050-682-8941"",""source"":""moe""},{""symbol"":""13993"",""name"":""א רחמים פעוטון"",""total_places_babies"":22,""total_places_toddlers"":16,""total_places_adults"":12,""source"":""mol""}]",education
welfare-999,"הגליל 1, טבריה",טבריה,govmap,,32.79,35.53,"[{""symbol"":""999"",""name"":""מועדונית הגליל"",""facility_type"":""מועדונית"",""source"":""welfare""}]",education
moh-123,"הירדן 5, טבריה",טבריה,govmap,,32.79,35.53,"[]",health`;

    const welfareCsv = `Misgeret_Id,Name,Type_Descr,Status_des,City_Name,Adrees,Telephone,Actual_Capacity,GisX,GisY,Organization,ORGANIZATIONS_BUSINES_NUM
917820,מעון יום כוכב,מעון יום,פעילה,טבריה,הגליל 10,04-6721111,19,247742,742875,עמותת אור,580112233
917821,מועדונית שכונתית,מועדונית,פעילה,טבריה,הגליל 12,0,30,247742,742875,0 ללא ארגון,-1`;

    const { mergedDaycares } = processEtlBatchInMemory({
      obudgetFacilitiesCsv: obudgetCsv,
      welfareFramesCsv: welfareCsv,
      moeGetMeonotJson: [
        {
          semeL_MISGERET_IRGUNIT: 11571,
          sheM_MISGERET_IRGUNIT: 'ילדותנו',
          semeL_MAON_KLKALA_MEHASAVA: null,
          semeL_BAALUT: '034567891',
          sheM_BAALUT: 'פלוני אלמוני',
          teuR_STATUS_RISHUY: 'בתהליך רישוי',
          codE_YISHUV_MISGERET: 30007,
          yishuV_MISGERET: 'ירושלים',
          rechoV_MISGERET: 'עלית הנוער',
          mispaR_BAIT: 8,
        },
      ],
      moeSanctionsJson: [
        {
          semeL_MISGERET_IRGUNIT: 11571,
          customeR_NAME: 'ילדותנו',
          suG_HAHAFARA: 'הפעלת מעון ללא רישיון',
          sacH_HAITZUM_HAKASPI: 30000,
          taricH_HAHAFARA: '2026-05-10T00:00:00',
          rechov: 'עלית הנוער',
          mispaR_BAYIT: 8,
          yishuv: 'ירושלים',
        },
      ],
    });

    // 3 valid daycares: moe-10393 (obudget), 917820 (welfare), 11571 (GetMeonot).
    // Excluded: welfare-999 (מועדונית), moh-123 (health), 917821 (מועדונית).
    expect(mergedDaycares).toHaveLength(3);

    const tiberias = mergedDaycares.find((d) => d.moeSymbol === '10393');
    expect(tiberias?.externalFacilityId).toBe(
      computeDeterministicFacilityId('moe-10393')
    );
    expect(tiberias?.molSymbol).toBe('13993');
    expect(tiberias?.officialCapacity).toBe(50);
    expect(tiberias?.isSubsidizedSymbol).toBe(true);

    const yaldutenu = mergedDaycares.find((d) => d.moeSymbol === '11571');
    expect(yaldutenu?.operatorCorpId).toBeNull();
    expect(yaldutenu?.hasOfficialSanction).toBe(true);
    expect(yaldutenu?.officialSanctionDate).toBe('2026-05-10');
    expect(yaldutenu?.officialSanctionText).toContain('30,000');

    expect(
      parseOpenBudgetFacilityRow({
        _id: 'x',
        facility_kind: 'community',
      })
    ).toBeNull();
    expect(
      parseWelfareFrameRow({
        Misgeret_Id: '1',
        Name: 'מרכז הורים',
        Type_Descr: 'מרכז הורים ילדים',
        Status_des: 'פעילה',
        City_Name: 'טבריה',
      })
    ).toBeNull();
  });

  it('verifies safety drop threshold, circuit-breaker fetchers, and cached Nominatim geocoding', async () => {
    expect(checkDropSafetyThreshold(1000, 800)).toEqual({
      safeToDeactivate: true,
      dropRatio: 0.2,
    });
    expect(checkDropSafetyThreshold(1000, 600)).toEqual({
      safeToDeactivate: false,
      dropRatio: 0.4,
    });

    const failingFetch = (async () =>
      new Response('error', { status: 503 })) as unknown as typeof fetch;
    const csvErr = await fetchCsvSafely('https://example.test/a.csv', failingFetch);
    expect(csvErr.ok).toBe(false);
    expect(csvErr.error).toContain('HTTP 503');

    const okMeonotFetch = (async () =>
      new Response(
        JSON.stringify({ count: 1, list: [{ semeL_MISGERET_IRGUNIT: 12345 }] }),
        { status: 200 }
      )) as unknown as typeof fetch;
    const meonotRes = await fetchMoEGetMeonotRecords(2027, okMeonotFetch, 10, 2);
    expect(meonotRes.ok).toBe(true);
    expect(meonotRes.data).toHaveLength(1);

    const okSanctionsFetch = (async () =>
      new Response(
        JSON.stringify({ count: 1, list: [{ customeR_NAME: 'גן א' }] }),
        { status: 200 }
      )) as unknown as typeof fetch;
    const sancRes = await fetchMoESanctionsRecords(okSanctionsFetch);
    expect(sancRes.ok).toBe(true);
    expect(sancRes.data).toHaveLength(1);

    // Cached Nominatim: 1 cache hit + 1 live lookup
    const insertedCache: unknown[][] = [];
    const fakeClient = {
      async query(sql: string, values: unknown[] = []) {
        if (sql.includes('SELECT address_key')) {
          return {
            rows: [
              { address_key: '5000:דיזנגוף:10', lat: 32.075, lng: 34.775, found: true },
            ],
          };
        }
        insertedCache.push(values);
        return { rows: [] };
      },
    };
    const mockNominatimFetch = (async () =>
      new Response(JSON.stringify([{ lat: '32.081', lon: '34.782' }]), {
        status: 200,
      })) as unknown as typeof fetch;

    const geoRes = await geocodeMissingAddressesCached(
      fakeClient as never,
      [
        { addressKey: '5000:דיזנגוף:10', cityCode: 5000, queryText: 'דיזנגוף 10, תל אביב' },
        { addressKey: '5000:ארלוזורוב:20', cityCode: 5000, queryText: 'ארלוזורוב 20, תל אביב' },
      ],
      { maxLiveLookupsPerRun: 5, delayMs: 0, fetchImpl: mockNominatimFetch }
    );
    expect(geoRes.cacheHits).toBe(1);
    expect(geoRes.liveLookups).toBe(1);
    expect(geoRes.liveHits).toBe(1);
    expect(geoRes.resolved.get('5000:ארלוזורוב:20')).toEqual({
      lat: 32.081,
      lng: 34.782,
    });
    expect(insertedCache).toHaveLength(1);
  });

  it('prevents age-group string regression, 3-6 tzaharon track corruption, TLV fallback coords, and duplicate city addresses', () => {
    // 1. PostgreSQL ENUM array parsing regression ("{3_6}" -> ['3_6'])
    expect(parsePgAgeGroupsArray('{3_6}')).toEqual(['3_6']);
    expect(parsePgAgeGroupsArray('{0_1,1_2,2_3}')).toEqual(['0_1', '1_2', '2_3']);
    expect(parsePgAgeGroupsArray(['3_6'])).toEqual(['3_6']);
    expect(parsePgAgeGroupsArray(null)).toEqual(['0_3']);

    // 2. Numeric-dash display names cleaned at ETL time
    expect(sanitizeDaycareDisplayName('200-13')).toBe('גן ילדים (קוד 200-13)');
    expect(sanitizeDaycareDisplayName('21-002')).toBe('גן ילדים (קוד 21-002)');

    // 3. Non-baseline city (Rahat 1161) registered with null/bogus TLV centroid must backfill real Rahat coords from peer record
    registerDynamicCities([
      { cityCode: 1161, cityNameHe: 'רהט', lat: 32.0853, lng: 34.7818 },
    ]);

    const { mergedDaycares } = processEtlBatchInMemory({
      moeMosdotEduRows: [
        {
          SEMEL_MOSAD: '624957',
          SHEM_MOSAD: 'אדמונית',
          TEUR_TAT_SUG_MISGERET: 'גן ילדים',
          TEUR_STATUS: 'פעיל',
          TEUR_MAMAD: 'רשמי',
          SEMEL_ISHUV_PNIM: '1161',
          ISV_SHEM_ISHUV: 'רהט',
          // ITM coordinates in Rahat (~31.39N, 34.75E)
          X: '176800',
          Y: '589000',
        },
      ],
      laborDaycaresRows: [
        {
          'סמל מעון': '99001',
          'שם מעון': 'אדמונית',
          'תיאור סוג מעון': 'צהרון',
          'קוד עיר': '1161',
          'שם עיר': 'רהט',
          'שם רחוב': 'רהט',
          'מספר בית': '',
        },
        {
          'סמל מעון': '99002',
          'שם מעון': 'מעון רהט',
          'תיאור סוג מעון': 'מעון',
          'קוד עיר': '1161',
          'שם עיר': 'רהט',
          'שם רחוב': 'רהט',
          'מספר בית': '',
        },
      ],
    });

    // 4. Verify 3_6 tzaharon NEVER gets corrupted to symbol_regulated
    const tzaharon = mergedDaycares.find((d) => d.molSymbol === '99001');
    expect(tzaharon).toBeDefined();
    expect(tzaharon?.ageGroupsSupported).toEqual(['3_6']);
    expect(tzaharon?.primaryTrack).toBe('municipal_tzaharon');
    expect(tzaharon?.fullAddressPublic).toBe('רהט'); // not "רהט, רהט"!

    // 5. Verify Rahat labor daycare received Rahat's real centroid (NOT Tel Aviv 32.0853!)
    const rahatDaycare = mergedDaycares.find((d) => d.molSymbol === '99002');
    expect(rahatDaycare).toBeDefined();
    expect(rahatDaycare!.lat).toBeGreaterThan(31.2);
    expect(rahatDaycare!.lat).toBeLessThan(31.6);
    expect(rahatDaycare?.isLocationApproximated).toBe(true);
    expect(rahatDaycare?.fullAddressPublic).toBe('רהט');

    // 6. Integrity audit passes with 0 violations
    const audit = validateEtlIntegrity(mergedDaycares);
    expect(audit.ok).toBe(true);
    expect(audit.violations).toEqual([]);
  });

  it('merges split DB rows cleanly in upsertMergedDaycaresToDb without hitting partial UNIQUE symbol collisions', async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const fakeClient = {
      async query(sql: string, params?: unknown[]) {
        queries.push({ sql, params });
        if (sql.includes('SELECT daycare_id')) {
          // Simulate two separate rows in DB (e.g. moe_symbol on Row A, welfare_symbol on Row B)
          return {
            rows: [
              { daycare_id: '11111111-1111-1111-1111-111111111111' },
              { daycare_id: '22222222-2222-2222-2222-222222222222' },
            ],
          };
        }
        return { rows: [] };
      },
    };

    const res = await upsertMergedDaycaresToDb(fakeClient as never, [
      {
        moeSymbol: '64303',
        welfareSymbol: '220801',
        displayName: 'מעון מאוחד',
        normalizedName: 'מאוחד',
        ageGroupsSupported: ['0_1', '1_2', '2_3'],
        primaryTrack: 'rehab_or_welfare',
        licensingRegime: 'daycare_law_0_3',
        cityCode: 5000,
        cityNameHe: 'תל אביב - יפו',
        fullAddressPublic: 'דיזנגוף 10, תל אביב - יפו',
        lat: 32.08,
        lng: 34.77,
        licenseStatus: 'active_license',
        isSubsidizedSymbol: true,
        hasActiveStopOrder: false,
        hasOfficialSanction: false,
        primaryOfficialSource: 'welfare',
        provenance: {
          sourceSystem: 'welfare',
          externalRecordId: '220801',
          sourceLicense: 'data.gov.il',
        },
        externalSources: [
          {
            sourceSystem: 'welfare',
            externalRecordId: '220801',
            sourceLicense: 'data.gov.il',
          },
        ],
      },
    ]);

    expect(res.upsertedDaycares).toBe(1);
    // Must re-point child records & clear unique symbols on extra row BEFORE updating keeper
    const clearExtraIdx = queries.findIndex(
      (q) =>
        q.sql.includes('is_active_in_registry = FALSE') &&
        q.sql.includes('welfare_symbol = NULL')
    );
    const updateKeeperIdx = queries.findIndex((q) =>
      q.sql.includes('WHERE daycare_id = $1')
    );
    expect(clearExtraIdx).toBeGreaterThan(-1);
    expect(updateKeeperIdx).toBeGreaterThan(clearExtraIdx);
    expect(
      queries.some((q) => q.sql.includes('UPDATE app_private.survey_submissions'))
    ).toBe(true);
  });

  it('falls back to Zero-PII MoE sanctions snapshot when cloud IP is geo-blocked (403), upgrades code-only names on merge, and enriches official TLV Layer 624 shelter_status', async () => {
    // 1. Simulate cloud 403 geo-block on GetMeonotWithItzumim -> must return verified Zero-PII fallback records
    const blockedFetch = (async () =>
      new Response('Forbidden', { status: 403 })) as unknown as typeof fetch;
    const sanctionsFallback = await fetchMoESanctionsRecords(blockedFetch);
    expect(sanctionsFallback.ok).toBe(true);
    expect(sanctionsFallback.usedFallback).toBe(true);
    expect((sanctionsFallback.data || []).length).toBeGreaterThanOrEqual(20);
    // Ensure Zero-PII in snapshot: no raw sheM_BEALIM or mispaR_TAGID fields
    for (const rec of sanctionsFallback.data || []) {
      expect(rec).not.toHaveProperty('sheM_BEALIM');
      expect(rec).not.toHaveProperty('mispaR_TAGID');
    }

    // 2. Expanded code-only name detection & upgrade during entity merge
    expect(sanitizeDaycareDisplayName('200 - 13')).toBe('גן ילדים (קוד 200-13)');
    expect(sanitizeDaycareDisplayName('21_002')).toBe('גן ילדים (קוד 21-002)');
    expect(sanitizeDaycareDisplayName('14-003-2')).toBe(
      'גן ילדים (קוד 14-003-2)'
    );
    expect(isCodeOnlyDaycareName('גן ילדים (קוד 21-002)')).toBe(true);
    expect(isCodeOnlyDaycareName('גן 002')).toBe(true);
    expect(isCodeOnlyDaycareName('מעון שקד')).toBe(false);

    // 3. Merge code-only record with real-named record + enrich from TLV GIS Layer 624 (Zero-PII)
    const { mergedDaycares } = processEtlBatchInMemory({
      laborDaycaresRows: [
        {
          'סמל מעון': '41092',
          'שם מעון': '21-002',
          'תיאור סוג מעון': 'מעון',
          'קוד עיר': '5000',
          'שם עיר': 'תל אביב - יפו',
          'שם רחוב': 'החשמונאים',
          'מספר בית': '96',
        },
        {
          'סמל מעון': '55111',
          'שם מעון': 'משפחתון נווה צדק',
          'תיאור סוג מעון': 'משפחתון',
          'קוד עיר': '5000',
          'שם עיר': 'תל אביב - יפו',
          'שם רחוב': 'שבזי',
          'מספר בית': '12',
        },
      ],
      moeGetMeonotJson: [
        {
          semeL_MISGERET_IRGUNIT: 88001,
          semeL_MAON_KLKALA_MEHASAVA: 41092,
          sheM_MISGERET_IRGUNIT: 'מעון אביב החשמונאים',
          teuR_STATUS_RISHUY: 'רישיון בתוקף',
          codE_YISHUV_MISGERET: 50005,
          yishuV_MISGERET: 'תל אביב - יפו',
          rechoV_MISGERET: 'החשמונאים',
          mispaR_BAIT: 96,
        },
      ],
      tlvGisLayer624Features: [
        {
          attributes: {
            OBJECTID: 10,
            UniqueId: 'TLV624-10',
            semel: '41092',
            name: 'מעון אביב',
            type: 'מעון סמל מסובסד',
            address: 'החשמונאים 96',
            neighborhood: 'לב תל אביב',
            phone_number: '03-9491131',
            potential_ichlus: 92,
            mmd: 'קיים מקלט בבניין',
            name_mang: 'שם פרטי שאסור לשמור',
          },
        },
        {
          attributes: {
            OBJECTID: 11,
            UniqueId: 'TLV624-11',
            semel: '55111',
            name: 'משפחתון נווה צדק',
            type: 'משפחתון סמל - בבית המטפלת',
            address: 'שבזי 12',
            neighborhood: 'נווה צדק',
            phone_number: '052-1234567',
            potential_ichlus: 5,
            mmd: 'לא קיים',
            name_mang: 'מטפלת פרטית',
          },
        },
        {
          attributes: {
            OBJECTID: 12,
            UniqueId: 'TLV624-12',
            semel: '999999',
            name: 'מעון שאינו מצטלב עם מאגר ארצי',
            type: 'יוניטף',
            address: 'סלמה 10',
            mmd: 'קיים',
          },
        },
      ],
    });

    // Only the 2 official daycares exist (non-intersecting Layer 624 record does NOT create standalone row)
    expect(mergedDaycares).toHaveLength(2);

    const aviv = mergedDaycares.find((d) => d.molSymbol === '41092');
    expect(aviv?.displayName).toBe('מעון אביב החשמונאים'); // Upgraded from "גן ילדים (קוד 21-002)"!
    expect(aviv?.officialShelterStatus).toBe('yes');
    expect(aviv?.officialCapacity).toBe(92);
    expect(aviv?.neighborhoodHe).toBe('לב תל אביב');
    expect(aviv?.officialPhonePublic).toBe('03-9491131');
    expect(
      aviv?.externalSources.some((s) => s.sourceSystem === 'tlv_gis_624')
    ).toBe(true);

    const homeCare = mergedDaycares.find((d) => d.molSymbol === '55111');
    expect(homeCare?.officialShelterStatus).toBe('no');
    // Personal 05x mobile phone on home משפחתון must NOT be exposed (D-23 Zero-PII)!
    expect(homeCare?.officialPhonePublic).toBeNull();

    // 4. Verify upsertMergedDaycaresToDb writes official shelter_status when non-unknown
    const executedSql: Array<{ sql: string; params?: unknown[] }> = [];
    const fakeDb = {
      async query(sql: string, params?: unknown[]) {
        executedSql.push({ sql, params });
        if (sql.includes('SELECT daycare_id')) {
          return {
            rows: [{ daycare_id: '33333333-3333-3333-3333-333333333333' }],
          };
        }
        return { rows: [] };
      },
    };
    await upsertMergedDaycaresToDb(fakeDb as never, [aviv!]);
    const updateCall = executedSql.find((q) =>
      q.sql.includes('WHERE daycare_id = $1')
    );
    expect(updateCall?.sql).toContain('shelter_status = CASE');
    expect(updateCall?.params).toContain('yes');
  });
});
