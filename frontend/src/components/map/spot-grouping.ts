export interface MinimalSpotInput {
  id: string;
  name: string;
  lat: number;
  lon: number;
  headline_price_nis: number | null;
}

export interface PointProps {
  daycareIds: string[];
  count: number;
  price: number | null;
  prices: number[];
}

export function computeMedianNumbers(values: number[]): number | null {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * מקבץ מסגרות קרובות עד 30 מטר לישויות GeoJSON עבור Supercluster (ניתן להרצה הן ב-Web Worker והן סינכרונית)
 */
export function buildSpotGroupFeatures(
  items: MinimalSpotInput[]
): GeoJSON.Feature<GeoJSON.Point, PointProps>[] {
  const COLOCATED_RADIUS_M = 30;
  const COLOCATED_RADIUS_SQ = COLOCATED_RADIUS_M * COLOCATED_RADIUS_M;
  const METERS_PER_DEG_LAT = 111320;
  const METERS_PER_DEG_LON = 94400; // cos(32°) * 111320 בישראל
  const CELL_DEG_LAT = COLOCATED_RADIUS_M / METERS_PER_DEG_LAT;
  const CELL_DEG_LON = COLOCATED_RADIUS_M / METERS_PER_DEG_LON;

  interface SpotGroup {
    latSum: number;
    lonSum: number;
    lat: number;
    lon: number;
    daycares: MinimalSpotInput[];
  }

  const spotGroups: SpotGroup[] = [];
  const cellMap = new Map<string, SpotGroup[]>();

  for (const item of items) {
    const cy = Math.floor(item.lat / CELL_DEG_LAT);
    const cx = Math.floor(item.lon / CELL_DEG_LON);
    let matchedGroup: SpotGroup | null = null;
    let bestDistSq = COLOCATED_RADIUS_SQ;

    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const candidates = cellMap.get(`${cy + dy}:${cx + dx}`);
        if (!candidates) continue;
        for (const g of candidates) {
          const dLatM = (item.lat - g.lat) * METERS_PER_DEG_LAT;
          const dLonM = (item.lon - g.lon) * METERS_PER_DEG_LON;
          const distSq = dLatM * dLatM + dLonM * dLonM;
          if (distSq <= bestDistSq) {
            bestDistSq = distSq;
            matchedGroup = g;
          }
        }
      }
    }

    if (matchedGroup) {
      matchedGroup.daycares.push(item);
      matchedGroup.latSum += item.lat;
      matchedGroup.lonSum += item.lon;
      matchedGroup.lat = matchedGroup.latSum / matchedGroup.daycares.length;
      matchedGroup.lon = matchedGroup.lonSum / matchedGroup.daycares.length;
    } else {
      const created: SpotGroup = {
        latSum: item.lat,
        lonSum: item.lon,
        lat: item.lat,
        lon: item.lon,
        daycares: [item],
      };
      spotGroups.push(created);
      const key = `${cy}:${cx}`;
      const bucket = cellMap.get(key);
      if (bucket) bucket.push(created);
      else cellMap.set(key, [created]);
    }
  }

  const collator = new Intl.Collator('he', { numeric: true });
  const features: GeoJSON.Feature<GeoJSON.Point, PointProps>[] = [];
  for (const { lat, lon, daycares } of spotGroups) {
    const sorted =
      daycares.length > 1
        ? [...daycares].sort((a, b) => collator.compare(a.name, b.name))
        : daycares;
    const prices = sorted
      .map((d) => d.headline_price_nis)
      .filter((p): p is number => p !== null);
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [lon, lat],
      },
      properties: {
        daycareIds: sorted.map((d) => d.id),
        count: sorted.length,
        price: computeMedianNumbers(prices),
        prices,
      },
    });
  }

  return features;
}
