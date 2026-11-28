import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import Supercluster from 'supercluster';
import { MapColorMode } from '../shell/AppHeader';
import { DaycareDetailDto } from '../../services/api-client';
import { useModalDismiss } from '../shell/useModalDismiss';

export type BaseMapStyleId =
  | 'osm_standard'
  | 'esri_street'
  | 'esri_gray'
  | 'esri_satellite'
  | 'open_topo';

interface BaseMapStyleMeta {
  id: BaseMapStyleId;
  labelHe: string;
  thumbClass: string;
  attributionText: string;
  attributionUrl: string;
  createLayer: () => L.Layer;
}

const BASE_MAP_STYLES: BaseMapStyleMeta[] = [
  {
    id: 'osm_standard',
    labelHe: 'מפת רחובות',
    thumbClass: 'thumb-streets',
    attributionText: '© OpenStreetMap contributors',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
    createLayer: () =>
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
      }),
  },
  {
    id: 'esri_satellite',
    labelHe: 'לוויין',
    thumbClass: 'thumb-satellite',
    attributionText: '© Esri, Maxar, Earthstar Geographics',
    attributionUrl: 'https://www.esri.com/',
    createLayer: () =>
      L.layerGroup([
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 19,
          }
        ),
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 19,
            pane: 'overlayPane',
          }
        ),
      ]),
  },
  {
    id: 'esri_street',
    labelHe: 'מפה נקייה',
    thumbClass: 'thumb-clean',
    attributionText: '© Esri, TomTom, FAO, NOAA, USGS',
    attributionUrl: 'https://www.esri.com/',
    createLayer: () =>
      L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
        {
          maxZoom: 19,
        }
      ),
  },
  {
    id: 'esri_gray',
    labelHe: 'מפה בהירה',
    thumbClass: 'thumb-light',
    attributionText: '© Esri, DeLorme, NAVTEQ',
    attributionUrl: 'https://www.esri.com/',
    createLayer: () =>
      L.layerGroup([
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 16,
          }
        ),
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
          {
            maxZoom: 16,
            pane: 'overlayPane',
          }
        ),
      ]),
  },
  {
    id: 'open_topo',
    labelHe: 'פני שטח',
    thumbClass: 'thumb-topo',
    attributionText: '© OpenStreetMap contributors, © OpenTopoMap (CC-BY-SA)',
    attributionUrl: 'https://opentopomap.org',
    createLayer: () =>
      L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        maxZoom: 17,
      }),
  },
];

export interface AddressPin {
  label: string;
  lat: number;
  lon: number;
}

export interface MapViewportBounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

export interface MapFlyToTarget {
  lat: number;
  lon: number;
  zoom?: number;
  bounds?: [[number, number], [number, number]];
  maxZoom?: number;
}

const ISRAEL_NATIONAL_BOUNDS: [[number, number], [number, number]] = [
  [29.49, 34.26],
  [33.34, 35.89],
];

interface DaycareMapProps {
  items: DaycareDetailDto[];
  selectedId: string | null;
  hoveredId: string | null;
  colorMode: MapColorMode;
  cityMedianPriceNis: number;
  flyToTarget: MapFlyToTarget | null;
  addressPin?: AddressPin | null;
  addressRadiusMeters?: number;
  onViewportBoundsChange?: (bounds: MapViewportBounds) => void;
  onClearAddressPin?: () => void;
  onSelectDaycare: (daycare: DaycareDetailDto) => void;
  onOpenFullProfile: (daycare: DaycareDetailDto) => void;
  onReportPriceForDaycare: (daycare: DaycareDetailDto) => void;
}

interface PointProps {
  daycareId: string;
  price: number | null;
  prices: number[];
}

interface ClusterProps {
  prices: number[];
}

function computeMedian(values: number[]): number | null {
  if (!values || values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * רכיב המפה הקרטוגרפית של "ילדי היקר" (D-32)
 * מבוסס Leaflet + שכבות בסיס חינמיות (0 ₪, ללא API Key) עם מתג החלפת תצוגה בסגנון Google Maps,
 * אגרגציית Supercluster בזום-אאוט וסיכות Price Pills בזום-אין.
 */
export const DaycareMap: React.FC<DaycareMapProps> = ({
  items,
  selectedId,
  hoveredId,
  colorMode,
  cityMedianPriceNis,
  flyToTarget,
  addressPin,
  addressRadiusMeters = 1000,
  onViewportBoundsChange,
  onClearAddressPin,
  onSelectDaycare,
  onOpenFullProfile,
  onReportPriceForDaycare,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.Layer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const addressLayerRef = useRef<L.LayerGroup | null>(null);
  const layerMenuRef = useRef<HTMLDivElement | null>(null);
  const attributionRef = useRef<HTMLDivElement | null>(null);
  const onViewportBoundsChangeRef = useRef(onViewportBoundsChange);
  onViewportBoundsChangeRef.current = onViewportBoundsChange;

  const [viewportVersion, setViewportVersion] = useState<number>(0);
  const [baseStyleId, setBaseStyleId] =
    useState<BaseMapStyleId>('osm_standard');
  const [layersOpen, setLayersOpen] = useState<boolean>(false);
  const [attributionOpen, setAttributionOpen] = useState<boolean>(false);

  useModalDismiss(layersOpen, () => setLayersOpen(false));
  useModalDismiss(attributionOpen, () => setAttributionOpen(false));

  // סגירת חלון בחירת סוג המפה או קרדיט בלחיצה מחוץ להם
  useEffect(() => {
    if (!layersOpen && !attributionOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        layersOpen &&
        layerMenuRef.current &&
        !layerMenuRef.current.contains(target)
      ) {
        setLayersOpen(false);
      }
      if (
        attributionOpen &&
        attributionRef.current &&
        !attributionRef.current.contains(target)
      ) {
        setAttributionOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [layersOpen, attributionOpen]);

  // אתחול מפת Leaflet במבט ארצי על ישראל (ללא שורת הקרדיט הדיפולטיבית — מוחלפת בכפתור ⓘ זעיר)
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [31.5, 34.95],
      zoom: 8,
      zoomControl: false,
      attributionControl: false,
    });

    if (
      typeof map.fitBounds === 'function' &&
      mapContainerRef.current.clientWidth > 0 &&
      mapContainerRef.current.clientHeight > 0
    ) {
      map.fitBounds(ISRAEL_NATIONAL_BOUNDS, { padding: [18, 18] });
    }

    L.control.zoom({ position: 'topleft' }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    const addressLayer = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = markersLayer;
    addressLayerRef.current = addressLayer;

    let boundsTimer: ReturnType<typeof setTimeout> | null = null;
    const emitBounds = () => {
      const b = map.getBounds();
      if (!b) return;
      onViewportBoundsChangeRef.current?.({
        north: b.getNorth(),
        south: b.getSouth(),
        east: b.getEast(),
        west: b.getWest(),
      });
    };

    const handleMoveEnd = () => {
      setViewportVersion((v) => v + 1);
      if (boundsTimer) clearTimeout(boundsTimer);
      boundsTimer = setTimeout(emitBounds, 100);
    };

    map.on('zoomend', handleMoveEnd);
    map.on('moveend', handleMoveEnd);
    emitBounds();

    return () => {
      if (boundsTimer) clearTimeout(boundsTimer);
      map.remove();
      mapInstanceRef.current = null;
      baseLayerRef.current = null;
      markersLayerRef.current = null;
      addressLayerRef.current = null;
    };
  }, []);

  // החלפת שכבת הבסיס
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current);
      baseLayerRef.current = null;
    }

    const styleMeta =
      BASE_MAP_STYLES.find((s) => s.id === baseStyleId) || BASE_MAP_STYLES[0];
    const nextLayer = styleMeta.createLayer();
    nextLayer.addTo(map);
    baseLayerRef.current = nextLayer;
  }, [baseStyleId]);

  // סנכרון התמקדות מפה בבחירת גן מהטבלה או עיר/כתובת מה-Autocomplete
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !flyToTarget) return;
    if (flyToTarget.bounds && typeof map.flyToBounds === 'function') {
      map.flyToBounds(flyToTarget.bounds, {
        padding: [6, 6],
        maxZoom: flyToTarget.maxZoom ?? 17,
        duration: 0.65,
      });
      return;
    }
    map.flyTo(
      [flyToTarget.lat, flyToTarget.lon],
      flyToTarget.zoom ?? Math.max(map.getZoom(), 15),
      { duration: 0.65 }
    );
  }, [flyToTarget]);

  // הצגת סמן כתובת בית / כתובת חופשית + עיגול רדיוס אינטראקטיבי (ברירת מחדל 1 ק"מ) על המפה
  useEffect(() => {
    const addressLayer = addressLayerRef.current;
    if (!addressLayer) return;
    addressLayer.clearLayers();
    if (!addressPin) return;

    const safeAddr = addressPin.label
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    if (typeof L.circle === 'function') {
      L.circle([addressPin.lat, addressPin.lon], {
        radius: addressRadiusMeters,
        color: '#053856',
        weight: 2,
        dashArray: '6 4',
        fillColor: '#97D6BE',
        fillOpacity: 0.16,
      }).addTo(addressLayer);
    }

    const homeIcon = L.divIcon({
      className: 'custom-address-pin-wrapper',
      html: `<div class="map-home-address-pin" title="${safeAddr}">🏠 ${safeAddr}</div>`,
      iconSize: [0, 0],
      iconAnchor: [0, 0],
    });
    L.marker([addressPin.lat, addressPin.lon], {
      icon: homeIcon,
      zIndexOffset: 2500,
    }).addTo(addressLayer);
  }, [addressPin, addressRadiusMeters]);

  // בניית אינדקס ה-Supercluster פעם אחת בלבד כשהרשימה משתנה (לעולם לא בזום/פאן/הובר!)
  const { clusterIndex, itemById } = useMemo(() => {
    const index = new Supercluster<PointProps, ClusterProps>({
      radius: 95,
      maxZoom: 17,
      minPoints: 2,
      map: (props) => ({
        prices: props.price !== null ? [props.price] : [],
      }),
      reduce: (accumulated, props) => {
        accumulated.prices = accumulated.prices.concat(props.prices);
      },
    });

    const features: GeoJSON.Feature<GeoJSON.Point, PointProps>[] = items.map(
      (item) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [item.lon, item.lat],
        },
        properties: {
          daycareId: item.id,
          price: item.headline_price_nis,
          prices: item.headline_price_nis !== null ? [item.headline_price_nis] : [],
        },
      })
    );

    index.load(features);
    const byId = new Map<string, DaycareDetailDto>(items.map((it) => [it.id, it]));
    return { clusterIndex: index, itemById: byId };
  }, [items]);

  // רינדור מהיר (<1ms) של האשכולות והסיכות הנראים בחלון המפה הנוכחי בלבד
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();

    const bounds = map.getBounds();
    const west = bounds.getWest();
    const south = bounds.getSouth();
    const east = bounds.getEast();
    const north = bounds.getNorth();
    const padLng = Math.max(0.005, (east - west) * 0.12);
    const padLat = Math.max(0.005, (north - south) * 0.12);
    const bbox: [number, number, number, number] = [
      west - padLng,
      south - padLat,
      east + padLng,
      north + padLat,
    ];
    const zoom = Math.round(map.getZoom());
    const rawClusters = clusterIndex.getClusters(bbox, zoom);

    // תקרת ביצועים קשיחה (180 סמנים גלויים במסך) המונעת תקיעות גם בריכוז קיצוני
    const MAX_VISIBLE_MARKERS = 180;
    const clusters =
      rawClusters.length <= MAX_VISIBLE_MARKERS
        ? rawClusters
        : rawClusters
            .slice()
            .sort((a, b) => {
              const pa = a.properties as unknown as Record<string, unknown>;
              const pb = b.properties as unknown as Record<string, unknown>;
              const aSelected = !pa.cluster && pa.daycareId === selectedId ? 1 : 0;
              const bSelected = !pb.cluster && pb.daycareId === selectedId ? 1 : 0;
              if (aSelected !== bSelected) return bSelected - aSelected;
              const aCluster = pa.cluster ? 1 : 0;
              const bCluster = pb.cluster ? 1 : 0;
              if (aCluster !== bCluster) return bCluster - aCluster;
              const aHasPrice = pa.price !== null && pa.price !== undefined ? 1 : 0;
              const bHasPrice = pb.price !== null && pb.price !== undefined ? 1 : 0;
              return bHasPrice - aHasPrice;
            })
            .slice(0, MAX_VISIBLE_MARKERS);

    const selectedDaycare = selectedId ? itemById.get(selectedId) || null : null;
    let selectedPinRendered = false;

    // זיהוי האשכול הקרוב ביותר המכיל את הגן הנבחר (בזום-אאוט בלבד: zoom < 16) כדי למנוע כפילות הבלטה בזום-אין
    let selectedClusterId: number | null = null;
    if (selectedDaycare && zoom < 16) {
      const hasIndividualSelectedPin = clusters.some((f) => {
        const p = f.properties as unknown as Record<string, unknown>;
        return !p.cluster && String(p.daycareId) === selectedDaycare.id;
      });
      if (!hasIndividualSelectedPin) {
        let bestDistSq = Infinity;
        for (const f of clusters) {
          const p = f.properties as unknown as Record<string, unknown>;
          if (!p.cluster) continue;
          const [cLon, cLat] = f.geometry.coordinates;
          const dLat = cLat - selectedDaycare.lat;
          const dLon = cLon - selectedDaycare.lon;
          const distSq = dLat * dLat + dLon * dLon;
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            selectedClusterId = Number(p.cluster_id);
          }
        }
      }
    }

    clusters.forEach((feature) => {
      const [lon, lat] = feature.geometry.coordinates;
      const props = feature.properties as unknown as Record<string, unknown>;
      const isCluster = Boolean(props.cluster);

      if (isCluster) {
        const clusterId = Number(props.cluster_id);
        const pointCount = Number(props.point_count || 0);
        const isSelectedCluster =
          selectedClusterId !== null && clusterId === selectedClusterId;
        const clusterPrices = Array.isArray(props.prices)
          ? (props.prices as number[])
          : [];
        const medianPrice = computeMedian(clusterPrices);

        let clusterToneClass = 'cluster-neutral';
        if (medianPrice !== null) {
          if (medianPrice <= 2700) {
            clusterToneClass = 'cluster-subsidized';
          } else if (medianPrice <= cityMedianPriceNis) {
            clusterToneClass = 'cluster-affordable';
          } else {
            clusterToneClass = 'cluster-expensive';
          }
        }

        const selectedClusterClass = isSelectedCluster
          ? 'cluster-contains-selected'
          : '';
        const selectedBadge = isSelectedCluster ? '📍 ' : '';
        const hasMedian = medianPrice !== null;
        const clusterHtml = hasMedian
          ? `
            <div class="supercluster-bubble ${clusterToneClass} ${selectedClusterClass}" role="button" tabindex="0" aria-label="אשכול של ${pointCount} גנים, חציון מחיר ₪${medianPrice.toLocaleString()}">
              <span class="cluster-price">${selectedBadge}₪${medianPrice.toLocaleString()}</span>
              <span class="cluster-count">${pointCount.toLocaleString()} גנים</span>
            </div>
          `
          : `
            <div class="supercluster-bubble ${clusterToneClass} cluster-count-only-bubble ${selectedClusterClass}" role="button" tabindex="0" aria-label="אשכול של ${pointCount} גנים">
              <span class="cluster-count cluster-count-only">${selectedBadge}${pointCount.toLocaleString()} גנים</span>
            </div>
          `;

        const icon = L.divIcon({
          className: 'custom-cluster-wrapper',
          html: clusterHtml,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

        const marker = L.marker([lat, lon], {
          icon,
          zIndexOffset: isSelectedCluster ? 1500 : 0,
        });
        marker.on('click', () => {
          const expansionZoom = Math.min(
            clusterIndex.getClusterExpansionZoom(clusterId),
            18
          );
          map.flyTo([lat, lon], Math.max(expansionZoom, zoom + 1), {
            duration: 0.45,
          });
        });
        markersLayer.addLayer(marker);
      } else {
        const daycareId = String(props.daycareId);
        const daycare = itemById.get(daycareId);
        if (!daycare) return;

        const isSelected = selectedId === daycare.id;
        if (isSelected) selectedPinRendered = true;
        const isHovered = hoveredId === daycare.id;

        // קביעת מחלקת צבע לפי מצב הצביעה הפעיל (D-32)
        let pillToneClass = 'pill-no-price';
        if (daycare.has_active_stop_order) {
          pillToneClass = 'pill-stop-order';
        } else if (colorMode === 'relative_price') {
          if (daycare.display_mode === 'no_price') {
            pillToneClass = 'pill-no-price';
          } else if (daycare.is_subsidized) {
            pillToneClass = 'pill-subsidized';
          } else if (
            daycare.headline_price_nis !== null &&
            daycare.headline_price_nis <= cityMedianPriceNis * 1.02
          ) {
            pillToneClass = 'pill-affordable';
          } else {
            pillToneClass = 'pill-above-median';
          }
        } else if (colorMode === 'supervision_status') {
          if (daycare.license_icon_code === 'valid') {
            pillToneClass = 'pill-affordable';
          } else if (daycare.license_icon_code === 'in_progress') {
            pillToneClass = 'pill-above-median';
          } else {
            pillToneClass = 'pill-stop-order';
          }
        } else if (colorMode === 'reports_count') {
          if (daycare.active_reports_count >= 3) {
            pillToneClass = 'pill-affordable';
          } else if (daycare.active_reports_count >= 1) {
            pillToneClass = 'pill-subsidized';
          } else {
            pillToneClass = 'pill-no-price';
          }
        }

        // קביעת סגנון המסגרת לפי דרגת אמינות המידע (D-31)
        const borderClass =
          daycare.display_mode === 'median' ||
          daycare.price_Trust_tier === 'official_regulated'
            ? 'pill-border-solid'
            : 'pill-border-dashed';

        const activeStateClass = isSelected
          ? 'pill-active-selected'
          : isHovered
            ? 'pill-hovered'
            : '';

        const safeName = daycare.name
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
        const shortName =
          daycare.name.length > 18
            ? `${daycare.name.slice(0, 17).trimEnd()}…`
            : daycare.name;
        const safeShortName = shortName
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
        const hasReportedPrice =
          daycare.display_mode !== 'no_price' &&
          daycare.headline_price_nis !== null;
        const selectedPinPrefix = isSelected ? '📍 ' : '';
        const pinLabelHtml = hasReportedPrice
          ? `${selectedPinPrefix}${safeShortName} · <strong>${daycare.price_pill_short_he}</strong>`
          : `${selectedPinPrefix}${safeShortName}`;

        const icon = L.divIcon({
          className: 'custom-price-pill-wrapper',
          html: `
            <div class="price-pill-marker ${pillToneClass} ${borderClass} ${activeStateClass}" title="${safeName} — ${daycare.price_formatted_he}">
              <span class="pill-text">${pinLabelHtml}</span>
            </div>
          `,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });

        const marker = L.marker([lat, lon], {
          icon,
          zIndexOffset: isSelected ? 2000 : isHovered ? 1000 : 0,
        });

        marker.on('click', () => {
          onSelectDaycare(daycare);
          if (daycare.display_mode === 'no_price') {
            onReportPriceForDaycare(daycare);
          } else {
            onOpenFullProfile(daycare);
          }
        });

        markersLayer.addLayer(marker);
      }
    });

    // בזום-אין (zoom >= 16): אם הגן הנבחר לא רונדר כסיכה בודדת (למשל ריכוז על אותה קואורדינטה) — מציגים סיכה בולטת עבורו מעל כולם
    if (selectedDaycare && !selectedPinRendered && zoom >= 16) {
      const safeName = selectedDaycare.name
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const shortName =
        selectedDaycare.name.length > 22
          ? `${selectedDaycare.name.slice(0, 21).trimEnd()}…`
          : selectedDaycare.name;
      const safeShortName = shortName
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const hasReportedPrice =
        selectedDaycare.display_mode !== 'no_price' &&
        selectedDaycare.headline_price_nis !== null;
      const pinLabelHtml = hasReportedPrice
        ? `📍 ${safeShortName} · <strong>${selectedDaycare.price_pill_short_he}</strong>`
        : `📍 ${safeShortName}`;

      const selectedIcon = L.divIcon({
        className: 'custom-price-pill-wrapper',
        html: `
          <div class="price-pill-marker pill-active-selected" title="${safeName} — ${selectedDaycare.price_formatted_he}">
            <span class="pill-text">${pinLabelHtml}</span>
          </div>
        `,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const selectedMarker = L.marker(
        [selectedDaycare.lat, selectedDaycare.lon],
        { icon: selectedIcon, zIndexOffset: 2000 }
      );
      selectedMarker.on('click', () => {
        onSelectDaycare(selectedDaycare);
        if (selectedDaycare.display_mode === 'no_price') {
          onReportPriceForDaycare(selectedDaycare);
        } else {
          onOpenFullProfile(selectedDaycare);
        }
      });
      markersLayer.addLayer(selectedMarker);
    }
  }, [
    clusterIndex,
    itemById,
    selectedId,
    hoveredId,
    colorMode,
    cityMedianPriceNis,
    viewportVersion,
    onSelectDaycare,
    onOpenFullProfile,
    onReportPriceForDaycare,
  ]);

  const jumpToBounds = (
    bounds: [[number, number], [number, number]],
    padding: [number, number] = [20, 20]
  ) => {
    mapInstanceRef.current?.flyToBounds(bounds, {
      padding,
      duration: 0.65,
    });
  };

  const activeBaseMeta =
    BASE_MAP_STYLES.find((s) => s.id === baseStyleId) || BASE_MAP_STYLES[0];

  return (
    <section className="map-pane-wrapper" aria-label="מפת מסגרות ומחירים">
      {/* סרגל קפיצה מהירה לאזורי פיילוט */}
      <div
        className="map-quick-jump-bar"
        role="toolbar"
        aria-label="ניווט מהיר במפה"
      >
        <button
          type="button"
          className="map-jump-chip"
          onClick={() =>
            jumpToBounds(
              [
                [29.49, 34.26],
                [33.34, 35.89],
              ],
              [18, 18]
            )
          }
        >
          🇮🇱 מבט ארצי
        </button>
        <button
          type="button"
          className="map-jump-chip"
          onClick={() =>
            jumpToBounds(
              [
                [32.029, 34.741],
                [32.146, 34.852],
              ],
              [24, 24]
            )
          }
        >
          📍 תל אביב-יפו
        </button>
        {addressPin && (
          <div className="map-address-focus-chip" role="status">
            <span className="map-address-label">🏠 {addressPin.label}</span>
            {onClearAddressPin && (
              <button
                type="button"
                className="map-address-clear-btn"
                aria-label="הסרת סמן כתובת"
                onClick={onClearAddressPin}
              >
                ✕
              </button>
            )}
          </div>
        )}
      </div>

      {/* קונטיינר מפת Leaflet */}
      <div ref={mapContainerRef} className="leaflet-map-canvas" />

      {/* מתג החלפת סוג מפה בסגנון Google Maps — בצד שמאל למטה */}
      <div className="map-layers-control" ref={layerMenuRef}>
        {layersOpen && (
          <div
            className="map-layers-popover"
            role="dialog"
            aria-label="בחירת סוג מפה"
          >
            <div className="layers-popover-header">
              <span>סוג מפה</span>
              <button
                type="button"
                className="layers-close-btn"
                aria-label="סגירת חלון סוג מפה"
                onClick={() => setLayersOpen(false)}
              >
                ✕
              </button>
            </div>

            <div className="layers-grid">
              {BASE_MAP_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className={`layer-option-card ${
                    baseStyleId === st.id ? 'active' : ''
                  }`}
                  onClick={() => {
                    setBaseStyleId(st.id);
                    setLayersOpen(false);
                  }}
                >
                  <span className={`layer-swatch ${st.thumbClass}`} />
                  <span className="layer-option-label">{st.labelHe}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <button
          type="button"
          className={`map-layers-fab ${activeBaseMeta.thumbClass}`}
          aria-expanded={layersOpen}
          aria-label={`החלפת סוג מפה — פעיל כעת: ${activeBaseMeta.labelHe}`}
          title={`סוג מפה פעיל: ${activeBaseMeta.labelHe}`}
          onClick={() => setLayersOpen((prev) => !prev)}
        >
          <span className="layers-fab-overlay">
            <span className="layers-fab-text">{activeBaseMeta.labelHe}</span>
          </span>
        </button>
      </div>

      {/* כפתור קרדיט מפה זעיר בפינה (מחליף את שורת הקרדיט הדיפולטיבית תוך שמירה על דרישות רישיון OSM/Esri) */}
      <div className="map-attribution-corner" ref={attributionRef}>
        <button
          type="button"
          className="map-attribution-btn"
          aria-label="מידע וקרדיט מפה"
          aria-expanded={attributionOpen}
          title="קרדיט מפה"
          onClick={() => setAttributionOpen((v) => !v)}
        >
          i
        </button>
        {attributionOpen && (
          <div className="map-attribution-popover" role="tooltip">
            <a
              href={activeBaseMeta.attributionUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {activeBaseMeta.attributionText}
            </a>
            <span> · נתונים: הסדנא לידע ציבורי (ODbL 1.0)</span>
          </div>
        )}
      </div>

      {/* מקרא קרטוגרפי דינמי לפי מצב הצביעה הנבחר (ללא הצגת מחירים) */}
      <aside className="map-legend-card" aria-label="מקרא סיכות המפה">
        <div className="legend-title">
          מקרא מפה —{' '}
          {colorMode === 'relative_price'
            ? 'רמת מחיר יחסית וסבסוד'
            : colorMode === 'supervision_status'
              ? 'סטטוס רישוי ופיקוח רשמי'
              : 'מספר דיווחי הורים'}
        </div>
        <div className="legend-items">
          {colorMode === 'relative_price' && (
            <>
              <span className="legend-badge pill-affordable pill-border-solid">
                זול / סביב החציון
              </span>
              <span className="legend-badge pill-above-median pill-border-solid">
                יקר מהחציון
              </span>
              <span className="legend-badge pill-subsidized pill-border-solid">
                מעון סמל / צהרון מפוקח
              </span>
              <span className="legend-badge pill-no-price pill-border-dashed">
                טרם דווח מחיר
              </span>
              <span className="legend-badge pill-stop-order pill-border-solid">
                צו הפסקה פעיל
              </span>
            </>
          )}

          {colorMode === 'supervision_status' && (
            <>
              <span className="legend-badge pill-affordable pill-border-solid">
                רישיון בתוקף / סמל מוכר
              </span>
              <span className="legend-badge pill-above-median pill-border-solid">
                בתהליך רישוי
              </span>
              <span className="legend-badge pill-stop-order pill-border-solid">
                ללא בקשה / צו הפסקה
              </span>
            </>
          )}

          {colorMode === 'reports_count' && (
            <>
              <span className="legend-badge pill-affordable pill-border-solid">
                קונצנזוס (3+ דיווחים · קו רציף)
              </span>
              <span className="legend-badge pill-subsidized pill-border-dashed">
                1–2 דיווחים (קו מקווקו)
              </span>
              <span className="legend-badge pill-no-price pill-border-dashed">
                טרם דווח (0 דיווחים)
              </span>
            </>
          )}
        </div>
      </aside>
    </section>
  );
};
