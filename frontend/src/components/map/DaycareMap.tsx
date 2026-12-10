import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import Supercluster from 'supercluster';
import { MapColorMode } from '../shell/AppHeader';
import { HEART_ICON_INLINE_SVG_HTML, HeartIcon } from '../shell/HeartIcon';
import { DaycareDetailDto } from '../../services/api-client';
import {
  computeDistanceMeters,
  formatDistanceAndWalkHe,
} from '../../utils/discovery-helpers';
import { formatCompactAgeRange } from '../shell/DaycareListTable';
import { useModalDismiss } from '../shell/useModalDismiss';
import {
  buildSpotGroupFeatures,
  computeMedianNumbers,
  PointProps,
} from './spot-grouping';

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
  visitedIds?: string[];
  savedIds?: string[];
  onToggleSaveId?: (id: string) => void;
  isMobileFullMap?: boolean;
  colorMode: MapColorMode;
  cityMedianPriceNis: number;
  flyToTarget: MapFlyToTarget | null;
  addressPin?: AddressPin | null;
  addressRadiusMeters?: number;
  onViewportBoundsChange?: (bounds: MapViewportBounds) => void;
  onClearAddressPin?: () => void;
  onRequestUserLocation?: () => void;
  isLocatingUser?: boolean;
  locationNoticeHe?: string | null;
  onPrefetchDaycare?: (id: string) => void;
  onSelectDaycare: (daycare: DaycareDetailDto | null) => void;
  onOpenFullProfile: (daycare: DaycareDetailDto) => void;
  onReportPriceForDaycare: (daycare: DaycareDetailDto) => void;
}

interface ClusterProps {
  prices: number[];
  totalDaycares: number;
}

function createSuperclusterFromFeatures(
  features: GeoJSON.Feature<GeoJSON.Point, PointProps>[]
): Supercluster<PointProps, ClusterProps> {
  const index = new Supercluster<PointProps, ClusterProps>({
    radius: 95,
    maxZoom: 17,
    minPoints: 2,
    map: (props) => ({
      prices: props.prices,
      totalDaycares: props.count,
    }),
    reduce: (accumulated, props) => {
      accumulated.prices = accumulated.prices.concat(props.prices);
      accumulated.totalDaycares += props.totalDaycares;
    },
  });
  index.load(features);
  return index;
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
  visitedIds = [],
  savedIds = [],
  onToggleSaveId,
  isMobileFullMap = false,
  colorMode,
  cityMedianPriceNis,
  flyToTarget,
  addressPin,
  addressRadiusMeters = 1000,
  onViewportBoundsChange,
  onClearAddressPin,
  onRequestUserLocation,
  isLocatingUser = false,
  locationNoticeHe = null,
  onPrefetchDaycare,
  onSelectDaycare,
  onOpenFullProfile,
  onReportPriceForDaycare,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const baseLayerRef = useRef<L.Layer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const activeMarkersRef = useRef<
    Map<
      string,
      {
        marker: L.Marker;
        signature: string;
        onClick: () => void;
      }
    >
  >(new Map());
  const addressLayerRef = useRef<L.LayerGroup | null>(null);
  const peekTouchStartXRef = useRef<number | null>(null);
  const layerMenuRef = useRef<HTMLDivElement | null>(null);
  const attributionRef = useRef<HTMLDivElement | null>(null);
  const legendRef = useRef<HTMLDivElement | null>(null);
  const onViewportBoundsChangeRef = useRef(onViewportBoundsChange);
  onViewportBoundsChangeRef.current = onViewportBoundsChange;
  const onSelectDaycareRef = useRef(onSelectDaycare);
  onSelectDaycareRef.current = onSelectDaycare;
  const hasInitialFitRef = useRef<boolean>(false);
  const pendingFlyToRef = useRef<DaycareMapProps['flyToTarget']>(null);
  const lastVisibleViewRef = useRef<{ center: L.LatLng; zoom: number } | null>(
    null
  );
  const isRestoringResizeRef = useRef<boolean>(false);
  const isHiddenByResizeRef = useRef<boolean>(false);

  const [viewportVersion, setViewportVersion] = useState<number>(0);
  const [baseStyleId, setBaseStyleId] =
    useState<BaseMapStyleId>('osm_standard');
  const [layersOpen, setLayersOpen] = useState<boolean>(false);
  const [attributionOpen, setAttributionOpen] = useState<boolean>(false);
  const [legendOpen, setLegendOpen] = useState<boolean>(false);
  const [colocatedGroup, setColocatedGroup] = useState<DaycareDetailDto[] | null>(
    null
  );

  useModalDismiss(layersOpen, () => setLayersOpen(false));
  useModalDismiss(attributionOpen, () => setAttributionOpen(false));
  useModalDismiss(legendOpen, () => setLegendOpen(false));
  useModalDismiss(colocatedGroup !== null, () => setColocatedGroup(null));

  // סגירת חלונות סוג מפה, קרדיט או מקרא בלחיצה מחוץ להם
  useEffect(() => {
    if (!layersOpen && !attributionOpen && !legendOpen) return;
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
      if (
        legendOpen &&
        legendRef.current &&
        !legendRef.current.contains(target)
      ) {
        setLegendOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [layersOpen, attributionOpen, legendOpen]);

  // אתחול מפת Leaflet במבט ארצי על ישראל (כולל טיפול בשינוי גודל ומעבר טאבים במובייל ללא רעידות)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const map = L.map(container, {
      center: [31.5, 34.95],
      zoom: 8,
      zoomControl: false,
      attributionControl: false,
    });

    const isContainerSized = () =>
      container.clientWidth > 0 && container.clientHeight > 0;

    if (typeof map.fitBounds === 'function' && isContainerSized()) {
      map.fitBounds(ISRAEL_NATIONAL_BOUNDS, { padding: [18, 18], animate: false });
      hasInitialFitRef.current = true;
      if (typeof map.getCenter === 'function') {
        lastVisibleViewRef.current = {
          center: map.getCenter(),
          zoom: map.getZoom(),
        };
      }
    }

    L.control.zoom({ position: 'topleft' }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    const addressLayer = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    markersLayerRef.current = markersLayer;
    addressLayerRef.current = addressLayer;

    let boundsTimer: ReturnType<typeof setTimeout> | null = null;
    const emitBounds = () => {
      // מונע שידור גבולות מנוונים (0x0) כשהמפה מוסתרת בטאב הטבלה במובייל
      const b = map.getBounds();
      if (!b) return;
      const north = b.getNorth();
      const south = b.getSouth();
      const east = b.getEast();
      const west = b.getWest();
      if (north <= south || east <= west) return;
      onViewportBoundsChangeRef.current?.({ north, south, east, west });
    };

    const handleMoveEnd = () => {
      if (
        isContainerSized() &&
        !isRestoringResizeRef.current &&
        typeof map.getCenter === 'function'
      ) {
        lastVisibleViewRef.current = {
          center: map.getCenter(),
          zoom: map.getZoom(),
        };
      }
      setViewportVersion((v) => v + 1);
      if (boundsTimer) clearTimeout(boundsTimer);
      boundsTimer = setTimeout(emitBounds, 100);
    };

    // ב-Leaflet כל zoomend משדר גם moveend — מאזינים ל-moveend בלבד למניעת רינדור כפול ורעידות
    map.on('moveend', handleMoveEnd);
    // לחיצה על שטח ריק במפה מבטלת סימון גן נבחר (בדיוק כמו ב-Google Maps)
    map.on('click', () => {
      onSelectDaycareRef.current(null);
    });
    emitBounds();

    // ResizeObserver: מרענן את Leaflet במעבר בין תצוגות תוך שמירה מדויקת על מרכז וזום קיימים
    let lastW = container.clientWidth;
    let lastH = container.clientHeight;
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect) return;
        const w = Math.round(rect.width);
        const h = Math.round(rect.height);
        if (w <= 0 || h <= 0) {
          lastW = 0;
          lastH = 0;
          isHiddenByResizeRef.current = true;
          return;
        }
        const becameVisible = lastW === 0 || lastH === 0;
        isHiddenByResizeRef.current = false;
        if (w !== lastW || h !== lastH) {
          lastW = w;
          lastH = h;
          isRestoringResizeRef.current = true;
          map.invalidateSize({ animate: false, pan: false });
          if (becameVisible && pendingFlyToRef.current) {
            const target = pendingFlyToRef.current;
            pendingFlyToRef.current = null;
            if (target.bounds && typeof map.fitBounds === 'function') {
              map.fitBounds(target.bounds, {
                padding: [6, 6],
                maxZoom: target.maxZoom ?? 17,
                animate: false,
              });
            } else if (typeof map.setView === 'function') {
              map.setView(
                [target.lat, target.lon],
                target.zoom ?? Math.max(map.getZoom(), 15),
                { animate: false }
              );
            }
            if (typeof map.getCenter === 'function') {
              lastVisibleViewRef.current = {
                center: map.getCenter(),
                zoom: map.getZoom(),
              };
            }
          } else if (
            becameVisible &&
            !hasInitialFitRef.current &&
            typeof map.fitBounds === 'function'
          ) {
            map.fitBounds(ISRAEL_NATIONAL_BOUNDS, {
              padding: [18, 18],
              animate: false,
            });
            hasInitialFitRef.current = true;
            if (typeof map.getCenter === 'function') {
              lastVisibleViewRef.current = {
                center: map.getCenter(),
                zoom: map.getZoom(),
              };
            }
          } else if (
            lastVisibleViewRef.current &&
            typeof map.setView === 'function'
          ) {
            // משמר בדיוק את המרכז והזום הקודמים גם במעבר מפה↔משולב↔רשימה
            map.setView(
              lastVisibleViewRef.current.center,
              lastVisibleViewRef.current.zoom,
              { animate: false }
            );
          }
          isRestoringResizeRef.current = false;
          setViewportVersion((v) => v + 1);
          emitBounds();
        }
      });
      resizeObserver.observe(container);
    }

    return () => {
      if (boundsTimer) clearTimeout(boundsTimer);
      resizeObserver?.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      baseLayerRef.current = null;
      markersLayerRef.current = null;
      activeMarkersRef.current.clear();
      addressLayerRef.current = null;
      hasInitialFitRef.current = false;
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
    if (isHiddenByResizeRef.current) {
      // המפה מוסתרת כרגע (מצב רשימה) — שומרים את היעד ליישום חד-פעמי בחזרה למפה/משולב
      pendingFlyToRef.current = flyToTarget;
      return;
    }
    pendingFlyToRef.current = null;
    if (typeof map.stop === 'function') {
      map.stop();
    }
    if (flyToTarget.bounds && typeof map.fitBounds === 'function') {
      map.fitBounds(flyToTarget.bounds, {
        padding: [6, 6],
        maxZoom: flyToTarget.maxZoom ?? 17,
        animate: true,
        duration: 0.35,
      });
      return;
    }
    if (typeof map.setView === 'function') {
      map.setView(
        [flyToTarget.lat, flyToTarget.lon],
        flyToTarget.zoom ?? Math.max(map.getZoom(), 15),
        { animate: true, duration: 0.35 }
      );
    } else if (typeof map.flyTo === 'function') {
      map.flyTo(
        [flyToTarget.lat, flyToTarget.lon],
        flyToTarget.zoom ?? Math.max(map.getZoom(), 15),
        { duration: 0.35 }
      );
    }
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

  // בניית אינדקס ה-Supercluster (ב-Web Worker עבור מאגרים גדולים של אלפי נקודות כדי לא לחסום את ה-Main Thread בטלפון, וסינכרונית למערכים קטנים/טסטים)
  const itemById = useMemo(
    () => new Map<string, DaycareDetailDto>(items.map((it) => [it.id, it])),
    [items]
  );

  const syncClusterIndex = useMemo(() => {
    if (typeof Worker !== 'undefined' && items.length >= 1500) {
      return null;
    }
    const features = buildSpotGroupFeatures(items);
    return createSuperclusterFromFeatures(features);
  }, [items]);

  const [workerClusterIndex, setWorkerClusterIndex] = useState<Supercluster<
    PointProps,
    ClusterProps
  > | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerJobIdRef = useRef<number>(0);

  useEffect(() => {
    if (syncClusterIndex !== null) {
      setWorkerClusterIndex(null);
      return;
    }
    if (typeof Worker === 'undefined') return;

    if (!workerRef.current) {
      try {
        workerRef.current = new Worker(
          new URL('./spot-grouping.worker.ts', import.meta.url),
          { type: 'module' }
        );
      } catch {
        // Fallback סינכרוני אם הדפדפן חסם טעינת Worker
        setWorkerClusterIndex(
          createSuperclusterFromFeatures(buildSpotGroupFeatures(items))
        );
        return;
      }
    }

    const jobId = ++workerJobIdRef.current;
    const worker = workerRef.current;
    const handleMessage = (
      ev: MessageEvent<{
        jobId: number;
        features: GeoJSON.Feature<GeoJSON.Point, PointProps>[];
      }>
    ) => {
      if (ev.data.jobId !== jobId) return;
      setWorkerClusterIndex(createSuperclusterFromFeatures(ev.data.features));
    };
    worker.addEventListener('message', handleMessage);
    worker.postMessage({
      jobId,
      items: items.map((it) => ({
        id: it.id,
        name: it.name,
        lat: it.lat,
        lon: it.lon,
        headline_price_nis: it.headline_price_nis,
      })),
    });

    return () => {
      worker.removeEventListener('message', handleMessage);
    };
  }, [items, syncClusterIndex]);

  useEffect(() => {
    return () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  const clusterIndex = useMemo(
    () =>
      syncClusterIndex ??
      workerClusterIndex ??
      createSuperclusterFromFeatures([]),
    [syncClusterIndex, workerClusterIndex]
  );

  const visitedSet = useMemo(() => new Set(visitedIds), [visitedIds]);
  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);

  // רינדור מהיר עם Marker Diffing + היררכיית סיכות דו-שכבתית (90 Price Pills + עד 220 Mini-Dots כך שאף גן לא נעלם)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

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

    // תקרת ביצועים נקייה (עד 180 סיכות Price Pills + Supercluster, ללא Mini-Dots אפורים מיותרים)
    const MAX_VISIBLE_MARKERS = 180;
    const prioritized =
      rawClusters.length <= MAX_VISIBLE_MARKERS
        ? rawClusters
        : rawClusters
            .slice()
            .sort((a, b) => {
              const pa = a.properties as unknown as Record<string, unknown>;
              const pb = b.properties as unknown as Record<string, unknown>;
              const aIds = Array.isArray(pa.daycareIds) ? (pa.daycareIds as string[]) : [];
              const bIds = Array.isArray(pb.daycareIds) ? (pb.daycareIds as string[]) : [];
              const aSelected = !pa.cluster && selectedId && aIds.includes(selectedId) ? 1 : 0;
              const bSelected = !pb.cluster && selectedId && bIds.includes(selectedId) ? 1 : 0;
              if (aSelected !== bSelected) return bSelected - aSelected;
              const aSaved = !pa.cluster && aIds.some((id) => savedSet.has(id)) ? 1 : 0;
              const bSaved = !pb.cluster && bIds.some((id) => savedSet.has(id)) ? 1 : 0;
              if (aSaved !== bSaved) return bSaved - aSaved;
              const aCluster = pa.cluster ? 1 : 0;
              const bCluster = pb.cluster ? 1 : 0;
              if (aCluster !== bCluster) return bCluster - aCluster;
              const aStack = aIds.length >= 2 ? 1 : 0;
              const bStack = bIds.length >= 2 ? 1 : 0;
              if (aStack !== bStack) return bStack - aStack;
              const aHasPrice = pa.price !== null && pa.price !== undefined ? 1 : 0;
              const bHasPrice = pb.price !== null && pb.price !== undefined ? 1 : 0;
              return bHasPrice - aHasPrice;
            })
            .slice(0, MAX_VISIBLE_MARKERS);

    const selectedDaycare = selectedId ? itemById.get(selectedId) || null : null;

    let selectedClusterId: number | null = null;
    if (selectedDaycare) {
      const hasRenderedSelectedSpot = prioritized.some((f) => {
        const p = f.properties as unknown as Record<string, unknown>;
        return (
          !p.cluster &&
          Array.isArray(p.daycareIds) &&
          (p.daycareIds as string[]).includes(selectedDaycare.id)
        );
      });
      if (!hasRenderedSelectedSpot) {
        let bestDistSq = Infinity;
        for (const f of prioritized) {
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

    const supportsIncrementalDiff =
      typeof (markersLayer as unknown as { removeLayer?: unknown }).removeLayer ===
      'function';
    if (!supportsIncrementalDiff) {
      markersLayer.clearLayers();
      activeMarkersRef.current.clear();
    }

    const nextActiveKeys = new Set<string>();

    const upsertMarker = (
      key: string,
      lat: number,
      lon: number,
      wrapperClass: string,
      html: string,
      zIndexOffset: number,
      onClick: () => void
    ) => {
      nextActiveKeys.add(key);
      const signature = `${lat.toFixed(5)}:${lon.toFixed(5)}:${zIndexOffset}:${html}`;
      const existing = supportsIncrementalDiff
        ? activeMarkersRef.current.get(key)
        : undefined;

      if (existing) {
        existing.onClick = onClick;
        if (existing.signature !== signature) {
          existing.signature = signature;
          const nextIcon = L.divIcon({
            className: wrapperClass,
            html,
            iconSize: [0, 0],
            iconAnchor: [0, 0],
          });
          if (typeof existing.marker.setIcon === 'function') {
            existing.marker.setIcon(nextIcon);
          }
          if (typeof existing.marker.setZIndexOffset === 'function') {
            existing.marker.setZIndexOffset(zIndexOffset);
          }
        }
        return;
      }

      const icon = L.divIcon({
        className: wrapperClass,
        html,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const entry = {
        marker: L.marker([lat, lon], { icon, zIndexOffset }),
        signature,
        onClick,
      };
      entry.marker.on('click', () => {
        entry.onClick();
      });
      markersLayer.addLayer(entry.marker);
      if (supportsIncrementalDiff) {
        activeMarkersRef.current.set(key, entry);
      }
    };

    prioritized.forEach((feature) => {
      const [lon, lat] = feature.geometry.coordinates;
      const props = feature.properties as unknown as Record<string, unknown>;
      const isCluster = Boolean(props.cluster);

      if (isCluster) {
        const clusterId = Number(props.cluster_id);
        const pointCount = Number(props.totalDaycares || props.point_count || 0);
        const isSelectedCluster =
          selectedClusterId !== null && clusterId === selectedClusterId;
        const clusterPrices = Array.isArray(props.prices)
          ? (props.prices as number[])
          : [];
        const medianPrice = computeMedianNumbers(clusterPrices);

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

        upsertMarker(
          `cluster:${zoom}:${clusterId}`,
          lat,
          lon,
          'custom-cluster-wrapper',
          clusterHtml,
          isSelectedCluster ? 1500 : 0,
          () => {
            const expansionZoom = Math.min(
              clusterIndex.getClusterExpansionZoom(clusterId),
              18
            );
            const leaves = clusterIndex.getLeaves(clusterId, 500);
            let minLat = Infinity;
            let maxLat = -Infinity;
            let minLon = Infinity;
            let maxLon = -Infinity;
            const leafDaycares: DaycareDetailDto[] = [];
            for (const leaf of leaves) {
              const [lLon, lLat] = leaf.geometry.coordinates;
              if (lLat < minLat) minLat = lLat;
              if (lLat > maxLat) maxLat = lLat;
              if (lLon < minLon) minLon = lLon;
              if (lLon > maxLon) maxLon = lLon;
              const ids = Array.isArray(leaf.properties.daycareIds)
                ? leaf.properties.daycareIds
                : [];
              for (const id of ids) {
                const dc = itemById.get(id);
                if (dc) leafDaycares.push(dc);
              }
            }
            const isTinySpread =
              leafDaycares.length >= 2 &&
              maxLat - minLat < 0.00027 &&
              maxLon - minLon < 0.00032;

            if (isTinySpread || (zoom >= 18 && leafDaycares.length >= 2)) {
              leafDaycares.sort((a, b) =>
                a.name.localeCompare(b.name, 'he', { numeric: true })
              );
              setColocatedGroup(leafDaycares);
              return;
            }

            map.flyTo([lat, lon], Math.max(expansionZoom, zoom + 1), {
              duration: 0.45,
            });
          }
        );
        return;
      }

      const ids = Array.isArray(props.daycareIds) ? (props.daycareIds as string[]) : [];
      const daycares = ids
        .map((id) => itemById.get(id))
        .filter((d): d is DaycareDetailDto => Boolean(d));
      if (daycares.length === 0) return;

      if (daycares.length >= 2) {
        const selectedInside = selectedId
          ? daycares.find((d) => d.id === selectedId) || null
          : null;
        const containsSelected = Boolean(selectedInside);
        const containsHovered = Boolean(
          hoveredId && daycares.some((d) => d.id === hoveredId)
        );
        const containsSaved = daycares.some((d) => savedSet.has(d.id));
        const groupPrices = daycares
          .map((d) => d.headline_price_nis)
          .filter((p): p is number => p !== null);
        const groupMedian = computeMedianNumbers(groupPrices);

        let labelHtml: string;
        if (selectedInside) {
          const shortSel =
            selectedInside.name.length > 14
              ? `${selectedInside.name.slice(0, 13).trimEnd()}…`
              : selectedInside.name;
          const safeSel = shortSel
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
          labelHtml = `📍 ${safeSel} <strong>(+${daycares.length - 1})</strong>`;
        } else {
          const savedPrefix = containsSaved ? `${HEART_ICON_INLINE_SVG_HTML} ` : '';
          labelHtml =
            groupMedian !== null
              ? `${savedPrefix}📚 ${daycares.length} מסגרות · <strong>₪${groupMedian.toLocaleString()}</strong>`
              : `${savedPrefix}📚 ${daycares.length} מסגרות`;
        }

        const stackStateClass = containsSelected
          ? 'pill-active-selected'
          : containsHovered
            ? 'pill-hovered'
            : '';

        const stackHtml = `
          <div class="price-pill-marker co-located-stack-pin ${stackStateClass}" role="button" tabindex="0" aria-label="${daycares.length} מסגרות במיקום זה — לחצו לבחירה" title="${daycares.length} מסגרות במיקום זה">
            <span class="pill-text">${labelHtml}</span>
          </div>
        `;

        upsertMarker(
          `stack:${ids[0]}:${ids.length}`,
          lat,
          lon,
          'custom-price-pill-wrapper',
          stackHtml,
          containsSelected ? 2100 : containsHovered ? 1200 : 500,
          () => {
            setColocatedGroup(daycares);
          }
        );
        return;
      }

      const daycare = daycares[0];
      const isSelected = selectedId === daycare.id;
      const isHovered = hoveredId === daycare.id;
      const isSaved = savedSet.has(daycare.id);
      const isVisited = !isSelected && visitedSet.has(daycare.id);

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

      const safeName = daycare.name
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

      const hasReportedPrice =
        daycare.display_mode !== 'no_price' &&
        daycare.headline_price_nis !== null;

      const handlePinClick = () => {
        onPrefetchDaycare?.(daycare.id);
        onSelectDaycare(daycare);
        if (!isMobileFullMap) {
          onOpenFullProfile(daycare);
        }
      };

      const borderClass =
        daycare.display_mode === 'median' ||
        daycare.price_Trust_tier === 'official_regulated'
          ? 'pill-border-solid'
          : 'pill-border-dashed';

      const activeStateClass = isSelected
        ? 'pill-active-selected'
        : isHovered
          ? 'pill-hovered'
          : isVisited
            ? 'pill-visited'
            : '';

      const shortName =
        daycare.name.length > 18
          ? `${daycare.name.slice(0, 17).trimEnd()}…`
          : daycare.name;
      const safeShortName = shortName
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      const selectedPinPrefix = isSelected
        ? '📍 '
        : isSaved
          ? `${HEART_ICON_INLINE_SVG_HTML} `
          : isVisited
            ? '<span class="pill-visited-mark">✓</span> '
            : '';
      const pinLabelHtml = hasReportedPrice
        ? `${selectedPinPrefix}${safeShortName} · <strong>${daycare.price_pill_short_he}</strong>`
        : `${selectedPinPrefix}${safeShortName}`;

      const pillHtml = `
        <div class="price-pill-marker ${pillToneClass} ${borderClass} ${activeStateClass}" title="${safeName} — ${daycare.price_formatted_he}">
          <span class="pill-text">${pinLabelHtml}</span>
        </div>
      `;

      upsertMarker(
        `pill:${daycare.id}`,
        lat,
        lon,
        'custom-price-pill-wrapper',
        pillHtml,
        isSelected ? 2000 : isHovered ? 1000 : isSaved ? 400 : 0,
        handlePinClick
      );
    });

    if (supportsIncrementalDiff) {
      for (const [key, entry] of activeMarkersRef.current.entries()) {
        if (!nextActiveKeys.has(key)) {
          (
            markersLayer as unknown as {
              removeLayer: (layer: L.Marker) => void;
            }
          ).removeLayer(entry.marker);
          activeMarkersRef.current.delete(key);
        }
      }
    }
  }, [
    clusterIndex,
    itemById,
    selectedId,
    hoveredId,
    visitedSet,
    savedSet,
    isMobileFullMap,
    colorMode,
    cityMedianPriceNis,
    viewportVersion,
    onPrefetchDaycare,
    onSelectDaycare,
    onOpenFullProfile,
    onReportPriceForDaycare,
  ]);

  const jumpToBounds = (
    bounds: [[number, number], [number, number]],
    padding: [number, number] = [20, 20]
  ) => {
    onSelectDaycare(null);
    if (typeof mapInstanceRef.current?.stop === 'function') {
      mapInstanceRef.current.stop();
    }
    mapInstanceRef.current?.flyToBounds(bounds, {
      padding,
      duration: 0.5,
    });
  };

  const activeBaseMeta =
    BASE_MAP_STYLES.find((s) => s.id === baseStyleId) || BASE_MAP_STYLES[0];

  const peekDaycare =
    isMobileFullMap && selectedId ? itemById.get(selectedId) || null : null;
  const peekIndex = peekDaycare
    ? items.findIndex((d) => d.id === peekDaycare.id)
    : -1;

  const stepPeekDaycare = (delta: number) => {
    if (items.length === 0 || peekIndex < 0) return;
    const nextIdx = (peekIndex + delta + items.length) % items.length;
    const target = items[nextIdx];
    if (target) {
      onPrefetchDaycare?.(target.id);
      onSelectDaycare(target);
      mapInstanceRef.current?.flyTo([target.lat, target.lon], Math.max(mapInstanceRef.current.getZoom(), 15), {
        duration: 0.3,
      });
    }
  };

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
      <div
        ref={mapContainerRef}
        className="leaflet-map-canvas"
        onTouchStart={() => {
          if (
            document.activeElement instanceof HTMLInputElement ||
            document.activeElement instanceof HTMLTextAreaElement
          ) {
            document.activeElement.blur();
          }
        }}
      />

      {/* כפתור GPS צף מתחת לכפתורי הזום (+/-) עם חיווי טעינה ברור (ללא שמירה בשרת) */}
      {onRequestUserLocation && (
        <button
          type="button"
          className={`map-locate-fab ${isLocatingUser ? 'locating' : ''}`}
          aria-label={
            isLocatingUser ? 'מאתר מיקום נוכחי...' : 'התמקדות במיקום הנוכחי'
          }
          title={isLocatingUser ? 'מאתר מיקום...' : 'המיקום שלי'}
          disabled={isLocatingUser}
          onClick={onRequestUserLocation}
        >
          {isLocatingUser ? (
            <span className="locate-spinner" aria-hidden="true" />
          ) : (
            '🎯'
          )}
        </button>
      )}

      {locationNoticeHe && (
        <div className="map-location-toast" role="status" aria-live="polite">
          {locationNoticeHe}
        </div>
      )}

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

      {/* כפתור מקרא קומפקטי בפינה הימנית-תחתונה (סגור כברירת מחדל בכל התצוגות) */}
      <div className="map-legend-control" ref={legendRef}>
        {legendOpen && (
          <aside
            className="map-legend-card"
            role="dialog"
            aria-label="מקרא סיכות המפה"
          >
            <div className="legend-header">
              <div className="legend-title">
                מקרא מפה —{' '}
                {colorMode === 'relative_price'
                  ? 'רמת מחיר יחסית וסבסוד'
                  : colorMode === 'supervision_status'
                    ? 'סטטוס רישוי ופיקוח רשמי'
                    : 'מספר דיווחי הורים'}
              </div>
              <button
                type="button"
                className="legend-close-btn"
                aria-label="סגירת מקרא המפה"
                onClick={() => setLegendOpen(false)}
              >
                ✕
              </button>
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
        )}

        <button
          type="button"
          className={`map-legend-toggle-btn ${legendOpen ? 'active' : ''}`}
          aria-expanded={legendOpen}
          aria-label="פתיחה או סגירה של מקרא המפה"
          title="מקרא מפה"
          onClick={() => setLegendOpen((prev) => !prev)}
        >
          <span className="legend-toggle-dots" aria-hidden="true">
            <span className="dot dot-green" />
            <span className="dot dot-orange" />
            <span className="dot dot-teal" />
          </span>
          <span className="legend-toggle-label">מקרא</span>
        </button>
      </div>

      {/* כרטיסון תצוגה מקדימה צף בתחתית המפה במצב "מפה מלאה" במובייל (בסגנון Airbnb / Google Maps) */}
      {peekDaycare && (
        <div
          className="mobile-map-peek-card"
          role="region"
          aria-label="תצוגה מקדימה של מסגרת"
          onTouchStart={(e) => {
            peekTouchStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const startX = peekTouchStartXRef.current;
            peekTouchStartXRef.current = null;
            const endX = e.changedTouches[0]?.clientX;
            if (startX === null || endX === undefined) return;
            const dx = endX - startX;
            if (Math.abs(dx) > 45 && items.length > 1) {
              stepPeekDaycare(dx > 0 ? 1 : -1);
            }
          }}
        >
          <div className="peek-card-top-row">
            <div className="peek-card-title-group">
              {items.length > 1 && (
                <div className="peek-nav-pair" role="group" aria-label="מעבר בין מסגרות במפה">
                  <button
                    type="button"
                    className="peek-nav-arrow"
                    aria-label="המסגרת הקודמת במפה"
                    onClick={() => stepPeekDaycare(-1)}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="9 6 15 12 9 18" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="peek-nav-arrow"
                    aria-label="המסגרת הבאה במפה"
                    onClick={() => stepPeekDaycare(1)}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="15 6 9 12 15 18" />
                    </svg>
                  </button>
                </div>
              )}
              <strong className="peek-card-title">{peekDaycare.name}</strong>
            </div>

            <div className="peek-card-icon-actions">
              {onToggleSaveId && (
                <button
                  type="button"
                  className={`peek-save-btn ${savedSet.has(peekDaycare.id) ? 'saved' : ''}`}
                  aria-label={
                    savedSet.has(peekDaycare.id)
                      ? 'הסרה מהמועדפים'
                      : 'שמירה במועדפים'
                  }
                  onClick={() => onToggleSaveId(peekDaycare.id)}
                >
                  <HeartIcon filled={savedSet.has(peekDaycare.id)} size={15} />
                </button>
              )}
              <button
                type="button"
                className="peek-close-btn"
                aria-label="סגירת תצוגה מקדימה"
                onClick={() => onSelectDaycare(null)}
              >
                ✕
              </button>
            </div>
          </div>

          <div className="peek-card-sub-row">
            <span className="peek-card-address">{peekDaycare.address}</span>
            {addressPin && (
              <span className="peek-distance-chip">
                📍{' '}
                {formatDistanceAndWalkHe(
                  computeDistanceMeters(
                    addressPin.lat,
                    addressPin.lon,
                    peekDaycare.lat,
                    peekDaycare.lon
                  )
                )}
              </span>
            )}
          </div>

          <div className="peek-card-bottom-row">
            <div className="peek-card-badges">
              <span className="compact-age-pill">
                {formatCompactAgeRange(
                  peekDaycare.target_age_groups,
                  peekDaycare.age_group_label_he
                )}
              </span>
              <span
                className={`peek-card-price ${peekDaycare.headline_price_nis === null ? 'muted' : ''}`}
              >
                {peekDaycare.headline_price_nis !== null
                  ? `₪${peekDaycare.headline_price_nis.toLocaleString()}`
                  : 'טרם דווח'}
              </span>
              <span
                className={`licensing-icon ${peekDaycare.license_icon_code}`}
                title={peekDaycare.license_status_label_he}
                aria-label={peekDaycare.license_status_label_he}
              />
            </div>

            <div className="peek-card-ctas">
              <button
                type="button"
                className="peek-report-mini-btn"
                onClick={() => onReportPriceForDaycare(peekDaycare)}
              >
                + מחיר
              </button>
              <button
                type="button"
                className="peek-open-full-btn"
                onClick={() => onOpenFullProfile(peekDaycare)}
              >
                לכרטיס הגן המלא
              </button>
            </div>
          </div>
        </div>
      )}

      {/* חלונית בחירה נגללת כאשר קיימות מספר מסגרות על אותה נקודה במפה */}
      {colocatedGroup && colocatedGroup.length > 0 && (
        <div
          className="colocated-picker-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setColocatedGroup(null);
          }}
        >
          <div
            className="colocated-picker-card"
            role="dialog"
            aria-label={`${colocatedGroup.length} מסגרות במיקום זה`}
          >
            <div className="colocated-picker-header">
              <strong>📍 {colocatedGroup.length} מסגרות במיקום זה</strong>
              <button
                type="button"
                className="colocated-picker-close"
                aria-label="סגירת רשימת המסגרות במיקום"
                onClick={() => setColocatedGroup(null)}
              >
                ✕
              </button>
            </div>
            <div className="colocated-picker-list">
              {colocatedGroup.map((dc) => {
                const ageText = formatCompactAgeRange(
                  dc.target_age_groups,
                  dc.age_group_label_he
                );
                const priceText =
                  dc.headline_price_nis !== null
                    ? `₪${dc.headline_price_nis.toLocaleString()}`
                    : 'טרם דווח';
                return (
                  <button
                    key={dc.id}
                    type="button"
                    className={`colocated-picker-item ${selectedId === dc.id ? 'active' : ''}`}
                    onClick={() => {
                      onSelectDaycare(dc);
                      onOpenFullProfile(dc);
                    }}
                  >
                    <div className="colocated-item-main">
                      <div className="colocated-item-title-row">
                        <span className="colocated-item-name">{dc.name}</span>
                        {dc.is_subsidized && (
                          <span className="subsidized-inline-tag">מסובסד</span>
                        )}
                        {dc.has_official_sanction && (
                          <span className="sanction-inline-tag">⚠️ עיצום</span>
                        )}
                      </div>
                      <span className="colocated-item-addr">{dc.address}</span>
                    </div>
                    <div className="colocated-item-meta">
                      <span className="compact-age-pill">{ageText}</span>
                      <span
                        className={`colocated-item-price ${dc.headline_price_nis === null ? 'muted' : ''}`}
                      >
                        {priceText}
                      </span>
                      <span
                        className={`licensing-icon ${dc.license_icon_code}`}
                        title={dc.license_status_label_he}
                        aria-hidden="true"
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
