import pg from 'pg';
import {
  haversineDistanceMeters,
  trigramSimilarity,
} from './csv-utils.js';
import {
  CanonicalDaycareCandidate,
  ExternalSourceProvenance,
  isCodeOnlyDaycareName,
  isTelAvivFallbackCoord,
  SanctionRecord,
  sanitizeDaycareDisplayName,
  TlvGis624EnrichmentRecord,
} from './official-sources-parsers.js';

function isValidIsraelPoint(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 29.4 &&
    lat <= 33.4 &&
    lng >= 34.2 &&
    lng <= 35.9
  );
}

function medianOf(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface MergedOfficialDaycare extends CanonicalDaycareCandidate {
  daycareId?: string;
  externalSources: ExternalSourceProvenance[];
}

/**
 * בדיקה האם קואורדינטה היא סנטרואיד עירוני כללי או קואורדינטת כתובת מדויקת
 */
function hasPreciseAddressCoordinates(c: CanonicalDaycareCandidate): boolean {
  return Boolean(c.streetNameHe && c.houseNumberPublic);
}

/**
 * מנוע איחוד ישויות היררכי בן 3 שכבות (3-Tier Deterministic Entity Resolution — D-38)
 * מאחד רשומות ממספר מאגרים רשמיים (חבילת המסגרות הארצית, GetMeonot, mosdot_edu, משרד העבודה, הרווחה ו-GIS ת"א 925)
 * לרשומה קנונית אחת לכל מסגרת, ללא כפילויות סיכות על המפה.
 */
export function resolveAndMergeOfficialDaycares(
  candidates: CanonicalDaycareCandidate[],
  sanctions: SanctionRecord[] = [],
  tlvGis624Enrichments: TlvGis624EnrichmentRecord[] = []
): MergedOfficialDaycare[] {
  const mergedList: MergedOfficialDaycare[] = [];

  // אינדקסים בזיכרון לשכבות 1 ו-2 (O(1) Lookup)
  const byMoeSymbol = new Map<string, MergedOfficialDaycare>();
  const byMolSymbol = new Map<string, MergedOfficialDaycare>();
  const byWelfareSymbol = new Map<string, MergedOfficialDaycare>();
  const byExternalFacilityId = new Map<string, MergedOfficialDaycare>();
  const byObudgetId = new Map<string, MergedOfficialDaycare>();
  const byMunicipalGisId = new Map<string, MergedOfficialDaycare>();
  const byCityAndRegime = new Map<string, MergedOfficialDaycare[]>();

  const indexRecord = (rec: MergedOfficialDaycare, isNew = false) => {
    if (rec.moeSymbol) byMoeSymbol.set(rec.moeSymbol, rec);
    if (rec.molSymbol) byMolSymbol.set(rec.molSymbol, rec);
    if (rec.welfareSymbol) byWelfareSymbol.set(rec.welfareSymbol, rec);
    if (rec.externalFacilityId)
      byExternalFacilityId.set(rec.externalFacilityId, rec);
    if (rec.obudgetFacilityId) byObudgetId.set(rec.obudgetFacilityId, rec);
    if (rec.municipalGisId) byMunicipalGisId.set(rec.municipalGisId, rec);
    if (isNew) {
      const bucketKey = `${rec.cityCode}:${rec.licensingRegime}`;
      const bucket = byCityAndRegime.get(bucketKey);
      if (bucket) {
        bucket.push(rec);
      } else {
        byCityAndRegime.set(bucketKey, [rec]);
      }
    }
  };

  for (const candidate of candidates) {
    let target: MergedOfficialDaycare | undefined;

    // שכבה 1: התאמת סמל רשמי מדויק (moe_symbol / mol_symbol / welfare_symbol)
    if (candidate.moeSymbol && byMoeSymbol.has(candidate.moeSymbol)) {
      target = byMoeSymbol.get(candidate.moeSymbol);
    } else if (candidate.molSymbol && byMolSymbol.has(candidate.molSymbol)) {
      target = byMolSymbol.get(candidate.molSymbol);
    } else if (
      candidate.welfareSymbol &&
      byWelfareSymbol.has(candidate.welfareSymbol)
    ) {
      target = byWelfareSymbol.get(candidate.welfareSymbol);
    }

    // שכבה 2: התאמת מזהה מסגרת חיצוני / מפתח התקציב / GIS עירוני
    if (!target) {
      if (
        candidate.externalFacilityId &&
        byExternalFacilityId.has(candidate.externalFacilityId)
      ) {
        target = byExternalFacilityId.get(candidate.externalFacilityId);
      } else if (
        candidate.obudgetFacilityId &&
        byObudgetId.has(candidate.obudgetFacilityId)
      ) {
        target = byObudgetId.get(candidate.obudgetFacilityId);
      } else if (
        candidate.municipalGisId &&
        byMunicipalGisId.has(candidate.municipalGisId)
      ) {
        target = byMunicipalGisId.get(candidate.municipalGisId);
      }
    }

    // שכבה 3: התאמה מרחבית-שמית מאונדקסת לפי יישוב ומשטר רישוי (O(1) bucket lookup)
    if (!target) {
      const bucketKey = `${candidate.cityCode}:${candidate.licensingRegime}`;
      const cityBucket = byCityAndRegime.get(bucketKey) || [];
      for (const existing of cityBucket) {
        const sameStreetAndHouse =
          Boolean(existing.streetNameHe) &&
          Boolean(existing.houseNumberPublic) &&
          existing.streetNameHe === candidate.streetNameHe &&
          existing.houseNumberPublic === candidate.houseNumberPublic;

        const nameSim = trigramSimilarity(
          existing.normalizedName,
          candidate.normalizedName
        );

        const isGisPlaceholder =
          existing.primaryOfficialSource === 'tlv_gis_925' ||
          candidate.primaryOfficialSource === 'tlv_gis_925';

        if (sameStreetAndHouse && (nameSim >= 0.6 || isGisPlaceholder)) {
          target = existing;
          break;
        }

        const distMeters = haversineDistanceMeters(
          existing.lat,
          existing.lng,
          candidate.lat,
          candidate.lng
        );
        if (distMeters <= 50 && nameSim >= 0.75) {
          target = existing;
          break;
        }
      }
    }

    if (!target) {
      const cleanedDisplayName = sanitizeDaycareDisplayName(candidate.displayName);
      const created: MergedOfficialDaycare = {
        ...candidate,
        displayName: cleanedDisplayName,
        externalSources: [candidate.provenance],
      };
      mergedList.push(created);
      indexRecord(created, true);
    } else {
      // מיזוג שדות משלים ללא דריסת מידע איכותי בערכי NULL
      target.externalFacilityId =
        target.externalFacilityId || candidate.externalFacilityId;
      target.obudgetFacilityId =
        target.obudgetFacilityId || candidate.obudgetFacilityId;
      target.moeSymbol = target.moeSymbol || candidate.moeSymbol;
      target.molSymbol = target.molSymbol || candidate.molSymbol;
      target.welfareSymbol = target.welfareSymbol || candidate.welfareSymbol;
      target.municipalGisId =
        target.municipalGisId || candidate.municipalGisId;

      // העדפת שם אמיתי ממרשם משרד החינוך / העבודה על פני שם גנרי של שכבת GIS או שם קוד מספרי בלבד
      const cleanedCandidateName = sanitizeDaycareDisplayName(
        candidate.displayName
      );
      if (
        (target.primaryOfficialSource === 'tlv_gis_925' &&
          candidate.primaryOfficialSource !== 'tlv_gis_925') ||
        (isCodeOnlyDaycareName(target.displayName) &&
          !isCodeOnlyDaycareName(cleanedCandidateName) &&
          candidate.primaryOfficialSource !== 'tlv_gis_925')
      ) {
        target.displayName = cleanedCandidateName;
        target.normalizedName = candidate.normalizedName;
        if (target.primaryOfficialSource === 'tlv_gis_925') {
          target.primaryOfficialSource = candidate.primaryOfficialSource;
        }
      }

      target.officialRegistryName =
        target.officialRegistryName || candidate.officialRegistryName;
      target.neighborhoodHe = target.neighborhoodHe || candidate.neighborhoodHe;
      target.streetNameHe = target.streetNameHe || candidate.streetNameHe;
      target.houseNumberPublic =
        target.houseNumberPublic || candidate.houseNumberPublic;
      if (
        (!target.officialShelterStatus ||
          target.officialShelterStatus === 'unknown') &&
        candidate.officialShelterStatus &&
        candidate.officialShelterStatus !== 'unknown'
      ) {
        target.officialShelterStatus = candidate.officialShelterStatus;
      }

      if (
        !hasPreciseAddressCoordinates(target) &&
        hasPreciseAddressCoordinates(candidate)
      ) {
        target.fullAddressPublic = candidate.fullAddressPublic;
      }

      const candidateHasValidRealCoords =
        !candidate.isLocationApproximated &&
        isValidIsraelPoint(candidate.lat, candidate.lng) &&
        !isTelAvivFallbackCoord(candidate.cityCode, candidate.lat, candidate.lng);
      const targetHasValidRealCoords =
        !target.isLocationApproximated &&
        isValidIsraelPoint(target.lat, target.lng) &&
        !isTelAvivFallbackCoord(target.cityCode, target.lat, target.lng);

      if (
        candidateHasValidRealCoords &&
        (!targetHasValidRealCoords ||
          target.needsGeocoding ||
          candidate.primaryOfficialSource === 'tlv_gis_925' ||
          candidate.primaryOfficialSource === 'facilities_datapackage' ||
          candidate.primaryOfficialSource === 'obudget' ||
          candidate.primaryOfficialSource === 'moe_mosdot')
      ) {
        target.lat = candidate.lat;
        target.lng = candidate.lng;
        target.isLocationApproximated = false;
        target.needsGeocoding = false;
      }

      target.operatorCorpId = target.operatorCorpId || candidate.operatorCorpId;
      if (
        (!target.operatorEntityName ||
          target.operatorEntityName === 'עוסק יחיד') &&
        candidate.operatorEntityName
      ) {
        target.operatorEntityName = candidate.operatorEntityName;
      }

      target.officialPhonePublic =
        target.officialPhonePublic || candidate.officialPhonePublic;
      target.officialCapacity =
        target.officialCapacity || candidate.officialCapacity;

      if (candidate.hasActiveStopOrder) {
        target.hasActiveStopOrder = true;
        target.licenseStatus = 'stop_order_active';
      } else if (target.licenseStatus !== 'stop_order_active') {
        if (
          candidate.licenseStatus === 'symbol_recognized' ||
          candidate.isSubsidizedSymbol
        ) {
          target.licenseStatus = 'symbol_recognized';
        } else if (
          candidate.licenseStatus === 'active_license' &&
          target.licenseStatus === 'municipal_verified'
        ) {
          target.licenseStatus = 'active_license';
        } else if (
          candidate.licenseStatus === 'in_licensing_process' &&
          target.licenseStatus === 'municipal_verified'
        ) {
          target.licenseStatus = 'in_licensing_process';
        }
      }

      if (candidate.isSubsidizedSymbol) {
        target.isSubsidizedSymbol = true;
        const isAge36 =
          target.ageGroupsSupported.includes('3_6') ||
          candidate.ageGroupsSupported.includes('3_6') ||
          target.primaryTrack === 'municipal_tzaharon' ||
          candidate.primaryTrack === 'municipal_tzaharon';
        target.primaryTrack = isAge36 ? 'municipal_tzaharon' : 'symbol_regulated';
      }

      const alreadyTracked = target.externalSources.some(
        (s) =>
          s.sourceSystem === candidate.provenance.sourceSystem &&
          s.externalRecordId === candidate.provenance.externalRecordId
      );
      if (!alreadyTracked) {
        target.externalSources.push(candidate.provenance);
      }

      indexRecord(target);
    }
  }

  // הצלבת עיצומים כספיים רשמיים (קודם התאמה דטרמיניסטית לפי moeSymbol, וגיבוי לפי שם+יישוב)
  for (const sanction of sanctions) {
    let matchedDaycare: MergedOfficialDaycare | undefined =
      sanction.moeSymbol ? byMoeSymbol.get(sanction.moeSymbol) : undefined;

    if (!matchedDaycare) {
      for (const daycare of mergedList) {
        const nameSim = trigramSimilarity(
          daycare.normalizedName,
          sanction.normalizedName
        );
        const addressMatchesCity = sanction.rawAddress.includes(
          daycare.cityNameHe.split(' ')[0]
        );
        if (nameSim >= 0.8 && addressMatchesCity) {
          matchedDaycare = daycare;
          break;
        }
      }
    }

    if (matchedDaycare) {
      matchedDaycare.hasOfficialSanction = true;
      matchedDaycare.officialSanctionDate = sanction.sanctionDate;
      matchedDaycare.officialSanctionText = sanction.sanctionText;
      matchedDaycare.externalSources.push({
        sourceSystem: 'moe_mirsham_sanctions',
        externalRecordId:
          sanction.moeSymbol ||
          `${sanction.normalizedName}-${sanction.sanctionDate || 'tashpaz'}`,
        sourceLicense: 'data.gov.il',
        rawStatusText: sanction.sanctionText,
      });
    }
  }

  // העשרת מסגרות רשמיות מצטלבות בתל אביב-יפו משכבה 624 העירונית (ממ"ד רשמי, קיבולת, שכונה וטלפון ללא PII)
  if (tlvGis624Enrichments.length > 0) {
    const tlvDaycares = mergedList.filter((d) => d.cityCode === 5000);
    for (const enrich of tlvGis624Enrichments) {
      let matched: MergedOfficialDaycare | undefined = enrich.semel
        ? byMolSymbol.get(enrich.semel) || byMoeSymbol.get(enrich.semel)
        : undefined;

      if (!matched) {
        for (const dc of tlvDaycares) {
          const sameAddress =
            Boolean(enrich.streetNameHe) &&
            Boolean(enrich.houseNumberPublic) &&
            dc.streetNameHe === enrich.streetNameHe &&
            dc.houseNumberPublic === enrich.houseNumberPublic;
          const nameSim = trigramSimilarity(
            dc.normalizedName,
            enrich.normalizedName
          );
          if (
            (sameAddress && nameSim >= 0.45) ||
            (sameAddress && isCodeOnlyDaycareName(dc.displayName)) ||
            nameSim >= 0.88
          ) {
            matched = dc;
            break;
          }
        }
      }

      if (matched) {
        if (
          isCodeOnlyDaycareName(matched.displayName) &&
          !isCodeOnlyDaycareName(enrich.name)
        ) {
          matched.displayName = sanitizeDaycareDisplayName(enrich.name);
        }
        if (enrich.officialShelterStatus !== 'unknown') {
          matched.officialShelterStatus = enrich.officialShelterStatus;
        }
        if (!matched.officialCapacity && enrich.officialCapacity) {
          matched.officialCapacity = enrich.officialCapacity;
        }
        if (!matched.neighborhoodHe && enrich.neighborhoodHe) {
          matched.neighborhoodHe = enrich.neighborhoodHe;
        }
        if (!matched.officialPhonePublic && enrich.officialPhonePublic) {
          matched.officialPhonePublic = enrich.officialPhonePublic;
        }
        const has624 = matched.externalSources.some(
          (s) =>
            s.sourceSystem === 'tlv_gis_624' &&
            s.externalRecordId === enrich.provenance.externalRecordId
        );
        if (!has624) {
          matched.externalSources.push(enrich.provenance);
        }
      }
    }
  }

  // השלמת סנטרואיד יישוב אמיתי בזיכרון עבור רשומות מקורבות/חסרות קואורדינטה (מונע זריקה למרכז תל אביב)
  const cityRealPoints = new Map<number, { lats: number[]; lngs: number[] }>();
  for (const d of mergedList) {
    if (
      !d.isLocationApproximated &&
      isValidIsraelPoint(d.lat, d.lng) &&
      !isTelAvivFallbackCoord(d.cityCode, d.lat, d.lng)
    ) {
      let entry = cityRealPoints.get(d.cityCode);
      if (!entry) {
        entry = { lats: [], lngs: [] };
        cityRealPoints.set(d.cityCode, entry);
      }
      entry.lats.push(d.lat);
      entry.lngs.push(d.lng);
    }
  }
  for (const d of mergedList) {
    const needsCityCentroid =
      !isValidIsraelPoint(d.lat, d.lng) ||
      isTelAvivFallbackCoord(d.cityCode, d.lat, d.lng);
    if (needsCityCentroid) {
      const entry = cityRealPoints.get(d.cityCode);
      if (entry && entry.lats.length > 0) {
        d.lat = medianOf(entry.lats);
        d.lng = medianOf(entry.lngs);
        d.isLocationApproximated = true;
      }
    }
  }

  return mergedList;
}

export interface EtlIntegrityAudit {
  ok: boolean;
  totalDaycares: number;
  violations: string[];
  stats: {
    duplicateMoeSymbols: number;
    duplicateMolSymbols: number;
    duplicateWelfareSymbols: number;
    mismatched36Track: number;
    mismatchedAgeRegime: number;
    nonTlvOnTlvFallback: number;
    invalidCoords: number;
    emptyAgeGroups: number;
  };
}

/**
 * ולידציית אינטגריטי אוטומטית לפני כתיבה ל-DB — מבטיחה שסיווג גילאים, מסלול, רישוי, סמלים וקואורדינטות עקביים לחלוטין.
 */
export function validateEtlIntegrity(
  daycares: MergedOfficialDaycare[]
): EtlIntegrityAudit {
  const seenMoe = new Set<string>();
  const seenMol = new Set<string>();
  const seenWelfare = new Set<string>();
  const stats = {
    duplicateMoeSymbols: 0,
    duplicateMolSymbols: 0,
    duplicateWelfareSymbols: 0,
    mismatched36Track: 0,
    mismatchedAgeRegime: 0,
    nonTlvOnTlvFallback: 0,
    invalidCoords: 0,
    emptyAgeGroups: 0,
  };

  for (const d of daycares) {
    if (d.moeSymbol) {
      if (seenMoe.has(d.moeSymbol)) stats.duplicateMoeSymbols++;
      seenMoe.add(d.moeSymbol);
    }
    if (d.molSymbol) {
      if (seenMol.has(d.molSymbol)) stats.duplicateMolSymbols++;
      seenMol.add(d.molSymbol);
    }
    if (d.welfareSymbol) {
      if (seenWelfare.has(d.welfareSymbol)) stats.duplicateWelfareSymbols++;
      seenWelfare.add(d.welfareSymbol);
    }
    if (!Array.isArray(d.ageGroupsSupported) || d.ageGroupsSupported.length === 0) {
      stats.emptyAgeGroups++;
    } else {
      const only36 = d.ageGroupsSupported.every((g) => g === '3_6');
      const has36 = d.ageGroupsSupported.includes('3_6');
      if (only36 && d.primaryTrack === 'symbol_regulated') {
        stats.mismatched36Track++;
      }
      if (only36 && d.licensingRegime === 'daycare_law_0_3') {
        stats.mismatchedAgeRegime++;
      }
      if (
        !has36 &&
        (d.licensingRegime === 'schools_law_3_6' ||
          d.licensingRegime === 'municipal_public')
      ) {
        stats.mismatchedAgeRegime++;
      }
    }
    if (isTelAvivFallbackCoord(d.cityCode, d.lat, d.lng)) {
      stats.nonTlvOnTlvFallback++;
    }
    if (!isValidIsraelPoint(d.lat, d.lng)) {
      stats.invalidCoords++;
    }
  }

  const violations: string[] = [];
  if (stats.duplicateMoeSymbols > 0)
    violations.push(`duplicateMoeSymbols=${stats.duplicateMoeSymbols}`);
  if (stats.duplicateMolSymbols > 0)
    violations.push(`duplicateMolSymbols=${stats.duplicateMolSymbols}`);
  if (stats.duplicateWelfareSymbols > 0)
    violations.push(`duplicateWelfareSymbols=${stats.duplicateWelfareSymbols}`);
  if (stats.mismatched36Track > 0)
    violations.push(`mismatched36Track=${stats.mismatched36Track}`);
  if (stats.mismatchedAgeRegime > 0)
    violations.push(`mismatchedAgeRegime=${stats.mismatchedAgeRegime}`);
  if (stats.nonTlvOnTlvFallback > 0)
    violations.push(`nonTlvOnTlvFallback=${stats.nonTlvOnTlvFallback}`);
  if (stats.emptyAgeGroups > 0)
    violations.push(`emptyAgeGroups=${stats.emptyAgeGroups}`);

  return {
    ok: violations.length === 0,
    totalDaycares: daycares.length,
    violations,
    stats,
  };
}

/**
 * מנגנון הגנה (Safety Threshold): מונע סימון רשומות כלא-פעילות במקרה של תקלה במקור ממשלתי
 * (אם כמות הרשומות הנכנסת צנחה ביותר מ-30% לעומת הכמות הפעילה ב-DB — עוצרים ולא מכבים רשומות)
 */
export function checkDropSafetyThreshold(
  previousActiveCount: number,
  incomingCount: number,
  maxAllowedDropRatio = 0.3
): { safeToDeactivate: boolean; dropRatio: number } {
  if (previousActiveCount <= 0) {
    return { safeToDeactivate: false, dropRatio: 0 };
  }
  const dropRatio = (previousActiveCount - incomingCount) / previousActiveCount;
  return {
    safeToDeactivate: dropRatio <= maxAllowedDropRatio,
    dropRatio: Number(dropRatio.toFixed(4)),
  };
}

/**
 * שמירה ועדכון (Upsert) של המסגרות המאוחדות ב-PostgreSQL ללא מחיקה פיזית לעולם (D-38: Soft-Status + ON DELETE RESTRICT)
 */
export async function upsertMergedDaycaresToDb(
  client: pg.PoolClient,
  daycares: MergedOfficialDaycare[]
): Promise<{ upsertedDaycares: number; upsertedSourceLinks: number }> {
  let upsertedDaycares = 0;
  let upsertedSourceLinks = 0;

  for (const d of daycares) {
    const incomingHasValidCoords =
      isValidIsraelPoint(d.lat, d.lng) &&
      !isTelAvivFallbackCoord(d.cityCode, d.lat, d.lng);
    const incomingIsApprox = Boolean(d.isLocationApproximated) || !incomingHasValidCoords;

    // חיפוש כל הרשומות הקיימות התואמות לכל אחד מהמזהים (אם מקורות שונים יצרו בעבר 2 שורות נפרדות, נאחד אותן כאן ללא התנגשות UNIQUE)
    const existingRes = await client.query<{ daycare_id: string }>(
      `
      SELECT daycare_id
      FROM public.daycares
      WHERE (moe_symbol IS NOT NULL AND moe_symbol = $1)
         OR (mol_symbol IS NOT NULL AND mol_symbol = $2)
         OR (external_facility_id IS NOT NULL AND external_facility_id = $3)
         OR (obudget_facility_id IS NOT NULL AND obudget_facility_id = $4)
         OR (municipal_gis_id IS NOT NULL AND municipal_gis_id = $5)
         OR (welfare_symbol IS NOT NULL AND welfare_symbol = $6)
      ORDER BY
        is_active_in_registry DESC,
        (mol_symbol IS NOT NULL) DESC,
        (external_facility_id IS NOT NULL) DESC,
        daycare_id ASC
      `,
      [
        d.moeSymbol || null,
        d.molSymbol || null,
        d.externalFacilityId || null,
        d.obudgetFacilityId || null,
        d.municipalGisId || null,
        d.welfareSymbol || null,
      ]
    );

    let daycareId: string;

    if (existingRes.rows.length > 0) {
      daycareId = existingRes.rows[0].daycare_id;

      // אם נמצאו יותר משורה אחת ב-DB שמתאחדות כעת לאותה מסגרת — מעבירים דיווחים/קישורים ומכבים רך את השורות העודפות לפני ה-UPDATE
      if (existingRes.rows.length > 1) {
        const extraIds = existingRes.rows.slice(1).map((r) => r.daycare_id);
        await client.query(
          `UPDATE app_private.survey_submissions SET daycare_id = $1 WHERE daycare_id = ANY($2::UUID[])`,
          [daycareId, extraIds]
        );
        await client.query(
          `UPDATE app_private.correction_requests SET daycare_id = $1 WHERE daycare_id = ANY($2::UUID[])`,
          [daycareId, extraIds]
        );
        await client.query(
          `UPDATE public.daycare_external_sources SET daycare_id = $1 WHERE daycare_id = ANY($2::UUID[])`,
          [daycareId, extraIds]
        );
        await client.query(
          `
          UPDATE public.daycares
          SET
            is_active_in_registry = FALSE,
            external_facility_id = NULL,
            obudget_facility_id = NULL,
            moe_symbol = NULL,
            mol_symbol = NULL,
            welfare_symbol = NULL,
            municipal_gis_id = NULL,
            updated_at = CURRENT_DATE
          WHERE daycare_id = ANY($1::UUID[])
          `,
          [extraIds]
        );
      }
      const incomingHasMeonot = d.externalSources.some(
        (s) => s.sourceSystem === 'moe_getmeonot'
      );
      await client.query(
        `
        UPDATE public.daycares SET
          external_facility_id = COALESCE($2, external_facility_id),
          obudget_facility_id = COALESCE($3, obudget_facility_id),
          moe_symbol = COALESCE($4, moe_symbol),
          mol_symbol = COALESCE($5, mol_symbol),
          welfare_symbol = COALESCE($6, welfare_symbol),
          municipal_gis_id = COALESCE($7, municipal_gis_id),
          display_name = $8,
          official_registry_name = COALESCE($9, official_registry_name),
          normalized_name = $10,
          age_groups_supported = $11::public.age_group_enum[],
          primary_track = CASE
            WHEN '3_6'::public.age_group_enum = ANY($11::public.age_group_enum[])
              AND ($12::public.framework_track_enum = 'symbol_regulated' OR primary_track = 'municipal_tzaharon')
              THEN 'municipal_tzaharon'::public.framework_track_enum
            WHEN (is_subsidized_symbol OR $26)
              AND NOT ('3_6'::public.age_group_enum = ANY($11::public.age_group_enum[]))
              AND $12::public.framework_track_enum = 'private_full_day'
              THEN 'symbol_regulated'::public.framework_track_enum
            ELSE $12::public.framework_track_enum
          END,
          licensing_regime = $13::public.licensing_regime_enum,
          city_code = $14,
          city_name_he = $15,
          neighborhood_he = COALESCE($35, neighborhood_he),
          street_name_he = COALESCE($16, street_name_he),
          house_number_public = COALESCE($17, house_number_public),
          full_address_public = CASE
            WHEN $18 = $15 AND full_address_public <> city_name_he AND LENGTH(full_address_public) > LENGTH(city_name_he)
              THEN full_address_public
            ELSE $18
          END,
          geom = CASE
            WHEN $32 = TRUE AND ($31 = FALSE OR is_location_approximated = TRUE)
              THEN ST_SetSRID(ST_MakePoint($19, $20), 4326)
            ELSE geom
          END,
          is_location_approximated = CASE
            WHEN $32 = TRUE AND $31 = FALSE THEN FALSE
            ELSE is_location_approximated
          END,
          operator_entity_name = COALESCE($21, operator_entity_name),
          operator_corp_id = COALESCE($22, operator_corp_id),
          official_phone_public = COALESCE($23, official_phone_public),
          official_capacity = COALESCE($24, official_capacity),
          license_status = CASE
            WHEN $27 = TRUE THEN 'stop_order_active'::public.license_status_enum
            WHEN has_active_stop_order = TRUE AND $33 = FALSE THEN 'stop_order_active'::public.license_status_enum
            WHEN (is_subsidized_symbol OR $26) AND $25::public.license_status_enum IN ('active_license', 'municipal_verified')
              THEN 'symbol_recognized'::public.license_status_enum
            ELSE $25::public.license_status_enum
          END,
          is_active_in_registry = TRUE,
          is_subsidized_symbol = (is_subsidized_symbol OR $26),
          has_active_stop_order = CASE
            WHEN $33 = TRUE THEN $27
            ELSE (has_active_stop_order OR $27)
          END,
          has_official_sanction = (has_official_sanction OR $28),
          official_sanction_date = COALESCE($29::DATE, official_sanction_date),
          official_sanction_text = COALESCE($30, official_sanction_text),
          shelter_status = CASE
            WHEN $34 IN ('yes', 'no') THEN $34::public.tri_state_status_enum
            ELSE shelter_status
          END,
          official_last_checked_at = CURRENT_DATE,
          updated_at = CURRENT_DATE
        WHERE daycare_id = $1
        `,
        [
          daycareId,
          d.externalFacilityId || null,
          d.obudgetFacilityId || null,
          d.moeSymbol || null,
          d.molSymbol || null,
          d.welfareSymbol || null,
          d.municipalGisId || null,
          d.displayName,
          d.officialRegistryName || null,
          d.normalizedName,
          d.ageGroupsSupported,
          d.primaryTrack,
          d.licensingRegime,
          d.cityCode,
          d.cityNameHe,
          d.streetNameHe || null,
          d.houseNumberPublic || null,
          d.fullAddressPublic,
          d.lng,
          d.lat,
          d.operatorEntityName || null,
          d.operatorCorpId || null,
          d.officialPhonePublic || null,
          d.officialCapacity || null,
          d.licenseStatus,
          d.isSubsidizedSymbol,
          d.hasActiveStopOrder,
          d.hasOfficialSanction,
          d.officialSanctionDate || null,
          d.officialSanctionText || null,
          incomingIsApprox,
          incomingHasValidCoords,
          incomingHasMeonot,
          d.officialShelterStatus || 'unknown',
          d.neighborhoodHe || null,
        ]
      );
    } else {
      if (!incomingHasValidCoords) {
        // מונע הכנסת רשומה ללא קואורדינטה תקינה בישראל (או על נקודת ת"א שגויה)
        continue;
      }
      const insertRes = await client.query<{ daycare_id: string }>(
        `
        INSERT INTO public.daycares (
          external_facility_id, obudget_facility_id, moe_symbol, mol_symbol,
          welfare_symbol, municipal_gis_id, display_name, official_registry_name,
          normalized_name, age_groups_supported, primary_track, licensing_regime,
          city_code, city_name_he, neighborhood_he, street_name_he, house_number_public,
          full_address_public, is_location_approximated, geom, operator_entity_name, operator_corp_id,
          official_phone_public, official_capacity, license_status,
          is_official_source, is_active_in_registry, is_subsidized_symbol,
          has_active_stop_order, has_official_sanction, official_sanction_date,
          official_sanction_text, shelter_status, primary_official_source
        ) VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8,
          $9, $10::public.age_group_enum[], $11::public.framework_track_enum, $12::public.licensing_regime_enum,
          $13, $14, $33, $15, $16,
          $17, $31, ST_SetSRID(ST_MakePoint($18, $19), 4326), $20, $21,
          $22, $23, $24::public.license_status_enum,
          TRUE, TRUE, $25,
          $26, $27, $28::DATE,
          $29, $32::public.tri_state_status_enum, $30
        ) RETURNING daycare_id
        `,
        [
          d.externalFacilityId || null,
          d.obudgetFacilityId || null,
          d.moeSymbol || null,
          d.molSymbol || null,
          d.welfareSymbol || null,
          d.municipalGisId || null,
          d.displayName,
          d.officialRegistryName || null,
          d.normalizedName,
          d.ageGroupsSupported,
          d.primaryTrack,
          d.licensingRegime,
          d.cityCode,
          d.cityNameHe,
          d.streetNameHe || null,
          d.houseNumberPublic || null,
          d.fullAddressPublic,
          d.lng,
          d.lat,
          d.operatorEntityName || null,
          d.operatorCorpId || null,
          d.officialPhonePublic || null,
          d.officialCapacity || null,
          d.licenseStatus,
          d.isSubsidizedSymbol,
          d.hasActiveStopOrder,
          d.hasOfficialSanction,
          d.officialSanctionDate || null,
          d.officialSanctionText || null,
          d.primaryOfficialSource,
          incomingIsApprox,
          d.officialShelterStatus || 'unknown',
          d.neighborhoodHe || null,
        ]
      );
      daycareId = insertRes.rows[0].daycare_id;
    }

    d.daycareId = daycareId;
    upsertedDaycares++;

    for (const src of d.externalSources) {
      await client.query(
        `
        INSERT INTO public.daycare_external_sources (
          daycare_id, source_system, external_record_id, source_license, raw_status_text, last_synced_at
        ) VALUES ($1, $2, $3, $4, $5, CURRENT_DATE)
        ON CONFLICT (source_system, external_record_id) DO UPDATE SET
          daycare_id = EXCLUDED.daycare_id,
          raw_status_text = COALESCE(EXCLUDED.raw_status_text, public.daycare_external_sources.raw_status_text),
          last_synced_at = CURRENT_DATE
        `,
        [
          daycareId,
          src.sourceSystem,
          src.externalRecordId,
          src.sourceLicense,
          src.rawStatusText || null,
        ]
      );
      upsertedSourceLinks++;
    }
  }

  return { upsertedDaycares, upsertedSourceLinks };
}
