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
  | 'osm_hot'
  | 'osm_standard'
  | 'esri_street'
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
    id: 'osm_hot',
    labelHe: 'מפה שקטה',
    thumbClass: 'thumb-hot',
    attributionText: '© OpenStreetMap contributors, Tiles: HOT / OSM France',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
    createLayer: () =>
      L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
        maxZoom: 19,
      }),
  },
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
    id: 'open_topo',
    labelHe: 'פני שטח',
    thumbClass: 'thumb-topo',
    attributionText: '© OpenStreetMap contributors, © OpenTopoMap (CC-BY-SA)',
    attributionUrl: 'https://opentopomap.org',
    createLayer: () =>
      L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
        maxNativeZoom: 17,
        maxZoom: 19,
      }),
  },
];

export interface AddressPin {
  label: string;
  lat: number;
  lon: number;
  showRedPin?: boolean;
}

const RADIUS_LANDMARKS = [
  { label: '0 ק״מ', meters: 0 },
  { label: '0.5 ק״מ', meters: 500 },
  { label: '1 ק״מ', meters: 1000 },
  { label: '1.5 ק״מ', meters: 1500 },
  { label: '2 ק״מ', meters: 2000 },
  { label: '5 ק״מ', meters: 5000 },
] as const;

export function metersToRadiusSliderPos(meters: number): number {
  const pts = RADIUS_LANDMARKS.map((l) => l.meters);
  if (meters <= 0) return 0;
  if (meters >= pts[pts.length - 1]) return 1000;
  const segSpan = 1000 / (pts.length - 1); // 200
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (meters >= pts[i] && meters <= pts[i + 1]) {
      const ratio = (meters - pts[i]) / (pts[i + 1] - pts[i]);
      return Math.round(i * segSpan + ratio * segSpan);
    }
  }
  return 400;
}

export function radiusSliderPosToMeters(pos: number): number {
  const pts = RADIUS_LANDMARKS.map((l) => l.meters);
  const clamped = Math.min(1000, Math.max(0, pos));
  if (clamped <= 0) return 0;
  const segSpan = 1000 / (pts.length - 1); // 200
  const idx = Math.min(pts.length - 2, Math.floor(clamped / segSpan));
  const ratio = (clamped - idx * segSpan) / segSpan;
  const rawMeters = pts[idx] + ratio * (pts[idx + 1] - pts[idx]);
  return Math.max(0, Math.round(rawMeters / 25) * 25);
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
  onColorModeChange?: (mode: MapColorMode) => void;
  cityMedianPriceNis: number;
  flyToTarget: MapFlyToTarget | null;
  addressPin?: AddressPin | null;
  areaBoundaryGeoJson?: Record<string, unknown> | null;
  addressRadiusMeters?: number;
  isRadiusActive?: boolean;
  onToggleRadiusActive?: (active: boolean) => void;
  onAddressRadiusChange?: (meters: number) => void;
  onViewportBoundsChange?: (bounds: MapViewportBounds) => void;
  onClearAddressPin?: () => void;
  onRequestUserLocation?: () => void;
  isLocatingUser?: boolean;
  locationNoticeHe?: string | null;
  onPrefetchDaycare?: (id: string) => void;
  onSelectDaycare: (daycare: DaycareDetailDto | null) => void;
  onOpenFullProfile: (daycare: DaycareDetailDto) => void;
  onReportPriceForDaycare?: (daycare: DaycareDetailDto) => void;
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
  onColorModeChange,
  cityMedianPriceNis,
  flyToTarget,
  addressPin,
  areaBoundaryGeoJson = null,
  addressRadiusMeters = 1000,
  isRadiusActive = true,
  onToggleRadiusActive,
  onAddressRadiusChange,
  onViewportBoundsChange,
  onClearAddressPin,
  onRequestUserLocation,
  isLocatingUser = false,
  locationNoticeHe = null,
  onPrefetchDaycare,
  onSelectDaycare,
  onOpenFullProfile,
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
    useState<BaseMapStyleId>('osm_hot');
  const [layersOpen, setLayersOpen] = useState<boolean>(false);
  const [attributionOpen, setAttributionOpen] = useState<boolean>(false);
  const [legendOpen, setLegendOpen] = useState<boolean>(false);
  const [radiusSheetOpen, setRadiusSheetOpen] = useState<boolean>(false);
  const [radiusUnit, setRadiusUnit] = useState<'km' | 'm'>('km');
  const [radiusTextDraft, setRadiusTextDraft] = useState<string>('1');
  const isEditingRadiusTextRef = useRef<boolean>(false);
  const [colocatedGroupIds, setColocatedGroupIds] = useState<string[] | null>(
    null
  );

  const setColocatedGroup = (group: DaycareDetailDto[] | null) => {
    setColocatedGroupIds(group && group.length > 0 ? group.map((d) => d.id) : null);
  };

  const formatRadiusForUnit = (meters: number, unit: 'km' | 'm', active: boolean): string => {
    if (!active || meters <= 0) return '0';
    return unit === 'km'
      ? String(Number((meters / 1000).toFixed(2)))
      : String(Math.round(meters));
  };

  useEffect(() => {
    if (isEditingRadiusTextRef.current) return;
    setRadiusTextDraft(
      formatRadiusForUnit(addressRadiusMeters, radiusUnit, isRadiusActive)
    );
  }, [addressRadiusMeters, radiusUnit, isRadiusActive]);

  useEffect(() => {
    if (!addressPin) setRadiusSheetOpen(false);
  }, [addressPin]);

  useModalDismiss(layersOpen, () => setLayersOpen(false));
  useModalDismiss(attributionOpen, () => setAttributionOpen(false));
  useModalDismiss(legendOpen, () => setLegendOpen(false));
  useModalDismiss(radiusSheetOpen, () => setRadiusSheetOpen(false));
  useModalDismiss(colocatedGroupIds !== null, () => setColocatedGroup(null));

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

    // כפתורי זום (+/-) הוסרו גם בלפטופ וגם במובייל להורדת עומס (זום בגלגלת/פד או במחוות אצבעות)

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

  // הצגת פוליגון גבול עיר/שכונה או תוואי רחוב (GeoJSON) + סיכה אדומה ועיגול רדיוס בבחירת כתובת
  useEffect(() => {
    const addressLayer = addressLayerRef.current;
    if (!addressLayer) return;
    addressLayer.clearLayers();

    if (
      areaBoundaryGeoJson &&
      typeof (L as unknown as { geoJSON?: unknown }).geoJSON === 'function'
    ) {
      const geoType = String(areaBoundaryGeoJson.type || '');
      const isLine =
        geoType === 'LineString' || geoType === 'MultiLineString';
      try {
        L.geoJSON(
          areaBoundaryGeoJson as unknown as GeoJSON.GeoJsonObject,
          {
            style: isLine
              ? {
                  color: '#e11d48',
                  weight: 5,
                  opacity: 0.78,
                }
              : {
                  color: '#0b5d7a',
                  weight: 2.4,
                  opacity: 0.85,
                  fillColor: '#0ea5e9',
                  fillOpacity: 0.08,
                },
          }
        ).addTo(addressLayer);
      } catch {
        // ignore malformed external GeoJSON
      }
    }

    if (!addressPin) return;

    const safeAddr = addressPin.label
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

    if (isRadiusActive && addressRadiusMeters > 0 && typeof L.circle === 'function') {
      L.circle([addressPin.lat, addressPin.lon], {
        radius: addressRadiusMeters,
        color: '#e11d48',
        weight: 1.8,
        dashArray: '6 4',
        fillColor: '#fb7185',
        fillOpacity: 0.1,
      }).addTo(addressLayer);
    }

    if (addressPin.showRedPin !== false) {
      const redPinSvg = `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M14 1C6.82 1 1 6.82 1 14C1 23.4 14 35 14 35C14 35 27 23.4 27 14C27 6.82 21.18 1 14 1Z" fill="#E11D48" stroke="#FFFFFF" stroke-width="2"/><circle cx="14" cy="14" r="5" fill="#FFFFFF"/></svg>`;
      const homeIcon = L.divIcon({
        className: 'custom-address-pin-wrapper',
        html: `<div class="map-red-address-pin" role="img" aria-label="מיקום נבחר: ${safeAddr}" title="${safeAddr}">${redPinSvg}</div>`,
        iconSize: [28, 36],
        iconAnchor: [14, 35],
      });
      L.marker([addressPin.lat, addressPin.lon], {
        icon: homeIcon,
        zIndexOffset: 2500,
      }).addTo(addressLayer);
    }
  }, [addressPin, addressRadiusMeters, isRadiusActive, areaBoundaryGeoJson]);

  // בניית אינדקס ה-Supercluster (ב-Web Worker עבור מאגרים גדולים של אלפי נקודות כדי לא לחסום את ה-Main Thread בטלפון, וסינכרונית למערכים קטנים/טסטים)
  const itemById = useMemo(
    () => new Map<string, DaycareDetailDto>(items.map((it) => [it.id, it])),
    [items]
  );

  // סנכרון חי של חלונית המסגרות החופפות מול תוצאות הסינון: מסגרות שכבר לא מתאימות לפילטר מוסרות, ואם לא נשארה אף מסגרת — החלונית נסגרת
  const colocatedGroup = useMemo(() => {
    if (!colocatedGroupIds || colocatedGroupIds.length === 0) return null;
    const active = colocatedGroupIds
      .map((id) => itemById.get(id))
      .filter((dc): dc is DaycareDetailDto => Boolean(dc));
    return active.length > 0 ? active : null;
  }, [colocatedGroupIds, itemById]);

  useEffect(() => {
    if (colocatedGroupIds && !colocatedGroup) {
      setColocatedGroupIds(null);
    }
  }, [colocatedGroupIds, colocatedGroup]);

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
        const clusterAria =
          medianPrice !== null
            ? `אשכול של ${pointCount} מסגרות, חציון מחיר ₪${medianPrice.toLocaleString()}`
            : `אשכול של ${pointCount} מסגרות`;
        const clusterHtml = `
          <div class="supercluster-bubble ${clusterToneClass} cluster-count-only-bubble ${selectedClusterClass}" role="button" tabindex="0" aria-label="${clusterAria}">
            <span class="cluster-count cluster-count-only">${pointCount.toLocaleString()}</span>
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
            // רק באשכול קטן או בזום מקסימלי שולפים את כל העלים (ללא מגבלת 500) כדי לבדוק חפיפה / לפתוח חלונית מסגרות
            if (zoom >= 18 || pointCount <= 500) {
              const leaves = clusterIndex.getLeaves(clusterId, Infinity);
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

        const stackStateClass = [
          containsSelected ? 'pill-active-selected' : '',
          containsHovered ? 'pill-hovered' : '',
          containsSaved ? 'stack-has-saved' : '',
        ]
          .filter(Boolean)
          .join(' ');

        const stackHtml = `
          <div class="price-pill-marker co-located-stack-pin ${stackStateClass}" role="button" tabindex="0" aria-label="${daycares.length} מסגרות במיקום זה — לחצו לבחירה" title="${daycares.length} מסגרות במיקום זה">
            <span class="pill-text">${daycares.length}</span>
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
        if (selectedId === daycare.id) {
          onOpenFullProfile(daycare);
        } else {
          onSelectDaycare(daycare);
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

      const showPriceBubble =
        hasReportedPrice && (zoom >= 15 || isSelected || isHovered);
      const savedMark = isSaved
        ? `<span class="pin-saved-heart">${HEART_ICON_INLINE_SVG_HTML}</span>`
        : '';

      const pillHtml = showPriceBubble
        ? `
          <div class="map-dot-pin-container has-callout ${pillToneClass} ${borderClass} ${activeStateClass}" role="button" tabindex="0" aria-label="${safeName} — ${daycare.price_formatted_he}" title="${safeName} — ${daycare.price_formatted_he}">
            <div class="map-pin-price-callout">${savedMark}<span>${daycare.price_pill_short_he}</span></div>
            <span class="map-pin-dot" />
          </div>
        `
        : `
          <div class="map-dot-pin-container dot-only ${pillToneClass} ${activeStateClass}" role="button" tabindex="0" aria-label="${safeName} — ${daycare.price_formatted_he}" title="${safeName} — ${daycare.price_formatted_he}">
            ${savedMark}
            <span class="map-pin-dot" />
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
  ]);

  const activeBaseMeta =
    BASE_MAP_STYLES.find((s) => s.id === baseStyleId) || BASE_MAP_STYLES[0];

  const isItemColocated = (candidate: DaycareDetailDto): boolean => {
    for (let i = 0; i < items.length; i += 1) {
      const other = items[i];
      if (other.id === candidate.id) continue;
      if (
        Math.abs(other.lat - candidate.lat) < 0.00035 &&
        Math.abs(other.lon - candidate.lon) < 0.00035 &&
        computeDistanceMeters(candidate.lat, candidate.lon, other.lat, other.lon) <= 25
      ) {
        return true;
      }
    }
    return false;
  };

  // מוסדות שמאוגדים תחת סיכת אשכול חופף (2+ מסגרות בטווח 25 מ׳) לא מציגים Peek Card
  const peekDaycare = useMemo(() => {
    if (!selectedId || colocatedGroup) return null;
    const candidate = itemById.get(selectedId) || null;
    if (!candidate) return null;
    return isItemColocated(candidate) ? null : candidate;
  }, [selectedId, colocatedGroup, itemById, items]);

  // רשימת הדפדוף של ה-Peek Card: רק מסגרות בודדות (לא חופפות) הנמצאות בתצוגת המפה הנוכחית (או קרובות לגן הנבחר), כדי ש"הקודם/הבא" תמיד יישאר באזור ותמיד יציג Peek Card
  const peekNavItems = useMemo(() => {
    if (!peekDaycare) return [];
    const map = mapInstanceRef.current;
    let pool = items;
    if (map && typeof map.getBounds === 'function') {
      const b = map.getBounds();
      const south = b.getSouth();
      const north = b.getNorth();
      const west = b.getWest();
      const east = b.getEast();
      if (north > south && east > west) {
        const inView = items.filter(
          (d) =>
            d.lat >= south &&
            d.lat <= north &&
            d.lon >= west &&
            d.lon <= east
        );
        if (inView.length > 0) {
          pool = inView;
        }
      }
    }
    // מסננים החוצה מוסדות חופפות (אשכולות מסגרות) וממיינים קרוב-לרחוק מהגן הנוכחי (או לפי שם קבוע בתוך התצוגה)
    const standalone = pool.filter(
      (d) => d.id === peekDaycare.id || !isItemColocated(d)
    );
    if (!standalone.some((d) => d.id === peekDaycare.id)) {
      standalone.unshift(peekDaycare);
    }
    return standalone.sort((a, b) => a.name.localeCompare(b.name, 'he'));
  }, [peekDaycare, items, viewportVersion]);

  const peekIndex = peekDaycare
    ? peekNavItems.findIndex((d) => d.id === peekDaycare.id)
    : -1;

  const stepPeekDaycare = (delta: number) => {
    if (peekNavItems.length <= 1 || peekIndex < 0) return;
    const nextIdx =
      (peekIndex + delta + peekNavItems.length) % peekNavItems.length;
    const target = peekNavItems[nextIdx];
    if (target) {
      onPrefetchDaycare?.(target.id);
      onSelectDaycare(target);
      mapInstanceRef.current?.flyTo(
        [target.lat, target.lon],
        Math.max(mapInstanceRef.current.getZoom(), 15),
        {
          duration: 0.3,
        }
      );
    }
  };

  const formattedRadiusShort =
    addressRadiusMeters >= 1000
      ? `${Number((addressRadiusMeters / 1000).toFixed(1))} ק״מ`
      : `${Math.round(addressRadiusMeters)} מ׳`;

  const applyRadiusMeters = (meters: number) => {
    if (meters <= 0) {
      onToggleRadiusActive?.(false);
      return;
    }
    const clamped = Math.min(10000, Math.max(50, Math.round(meters)));
    if (!isRadiusActive) {
      onToggleRadiusActive?.(true);
    }
    onAddressRadiusChange?.(clamped);
  };

  return (
    <section className="map-pane-wrapper" aria-label="מפת מסגרות ומחירים">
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

      {/* פינה ימנית-עליונה: כפתור רדיוס (הכי ימני כשיש מיקום פעיל) ומשמאלו כפתור המיקום שלי */}
      <div className="map-top-right-controls">
        {addressPin && onAddressRadiusChange && (
          <button
            type="button"
            className={`map-radius-fab ${radiusSheetOpen ? 'active' : ''} ${
              !isRadiusActive ? 'radius-off' : ''
            }`}
            aria-expanded={radiusSheetOpen}
            aria-label={`קביעת רדיוס סביב המיקום הנבחר — פעיל כעת: ${
              isRadiusActive ? formattedRadiusShort : 'כבוי'
            }`}
            onClick={() => {
              if (!isRadiusActive) {
                onToggleRadiusActive?.(true);
              }
              setRadiusSheetOpen((prev) => !prev);
            }}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" strokeDasharray="4 2" />
              <circle cx="12" cy="12" r="2.5" fill="currentColor" />
              <line x1="12" y1="12" x2="18" y2="6" />
            </svg>
            <span className="map-radius-fab-label">רדיוס</span>
            <span className="map-radius-fab-val">
              {isRadiusActive ? formattedRadiusShort : 'כבוי'}
            </span>
          </button>
        )}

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
      </div>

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

      {/* כפתור מקרא + צביעת סיכות מאוחד בפינה הימנית-תחתונה (ללא המילה "מקרא") */}
      <div className="map-legend-control" ref={legendRef}>
        {legendOpen && (
          <aside
            className="map-legend-card"
            role="dialog"
            aria-label="מקרא וצביעת סיכות המפה"
          >
            <div className="legend-header">
              <div className="legend-title">צביעה ומקרא סיכות</div>
              <button
                type="button"
                className="legend-close-btn"
                aria-label="סגירת מקרא המפה"
                onClick={() => setLegendOpen(false)}
              >
                ✕
              </button>
            </div>

            {onColorModeChange && (
              <div
                className="legend-color-mode-tabs"
                role="radiogroup"
                aria-label="בחירת צביעת סיכות במפה"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={colorMode === 'relative_price'}
                  className={`legend-mode-tab ${colorMode === 'relative_price' ? 'active' : ''}`}
                  onClick={() => onColorModeChange('relative_price')}
                >
                  מחיר יחסי
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={colorMode === 'supervision_status'}
                  className={`legend-mode-tab ${colorMode === 'supervision_status' ? 'active' : ''}`}
                  onClick={() => onColorModeChange('supervision_status')}
                >
                  רישוי ופיקוח
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={colorMode === 'reports_count'}
                  className={`legend-mode-tab ${colorMode === 'reports_count' ? 'active' : ''}`}
                  onClick={() => onColorModeChange('reports_count')}
                >
                  כמות דיווחים
                </button>
              </div>
            )}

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
                    מעון סמל / מפוקח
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
                    קונצנזוס (3+ דיווחים)
                  </span>
                  <span className="legend-badge pill-subsidized pill-border-dashed">
                    1–2 דיווחים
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
          className={`map-legend-toggle-btn icon-only ${legendOpen ? 'active' : ''}`}
          aria-expanded={legendOpen}
          aria-label="פתיחה או סגירה של מקרא וצביעת המפה"
          title="צביעה ומקרא מפה"
          onClick={() => setLegendOpen((prev) => !prev)}
        >
          <span className="legend-toggle-dots" aria-hidden="true">
            <span className="dot dot-green" />
            <span className="dot dot-orange" />
            <span className="dot dot-teal" />
          </span>
        </button>
      </div>

      {/* חלונית תחתונה לקביעת רדיוס סביב המיקום הנבחר */}
      {radiusSheetOpen && addressPin && onAddressRadiusChange && (
        <div
          className="map-radius-bottom-sheet"
          role="dialog"
          aria-label="קביעת רדיוס"
        >
          <div className="radius-sheet-header">
            <strong className="radius-sheet-title">קביעת רדיוס</strong>
            <div className="radius-sheet-inline-input-group">
              <input
                type="text"
                inputMode="decimal"
                className="radius-sheet-number-input"
                aria-label="הזנת רדיוס ידנית"
                value={radiusTextDraft}
                onFocus={() => {
                  isEditingRadiusTextRef.current = true;
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  setRadiusTextDraft(raw);
                  const trimmed = raw.trim();
                  if (trimmed === '') return;
                  const num = Number(trimmed);
                  if (!Number.isFinite(num) || num < 0) return;
                  if (num === 0) {
                    applyRadiusMeters(0);
                    return;
                  }
                  const metersVal = radiusUnit === 'km' ? num * 1000 : num;
                  if (metersVal >= 50) {
                    applyRadiusMeters(metersVal);
                  }
                }}
                onBlur={() => {
                  isEditingRadiusTextRef.current = false;
                  const trimmed = radiusTextDraft.trim();
                  const num = Number(trimmed);
                  if (trimmed === '' || !Number.isFinite(num) || num <= 0) {
                    if (trimmed === '0') {
                      applyRadiusMeters(0);
                      setRadiusTextDraft('0');
                    } else {
                      setRadiusTextDraft(
                        formatRadiusForUnit(
                          addressRadiusMeters,
                          radiusUnit,
                          isRadiusActive
                        )
                      );
                    }
                    return;
                  }
                  const metersVal = radiusUnit === 'km' ? num * 1000 : num;
                  applyRadiusMeters(metersVal);
                  setRadiusTextDraft(
                    formatRadiusForUnit(
                      Math.min(10000, Math.max(50, Math.round(metersVal))),
                      radiusUnit,
                      true
                    )
                  );
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.currentTarget as HTMLInputElement).blur();
                  }
                }}
              />
              <div className="radius-unit-switch" role="group" aria-label="יחידת מרחק">
                <button
                  type="button"
                  className={`radius-unit-btn ${radiusUnit === 'km' ? 'active' : ''}`}
                  onClick={() => {
                    isEditingRadiusTextRef.current = false;
                    setRadiusUnit('km');
                    setRadiusTextDraft(
                      formatRadiusForUnit(addressRadiusMeters, 'km', isRadiusActive)
                    );
                  }}
                >
                  ק״מ
                </button>
                <button
                  type="button"
                  className={`radius-unit-btn ${radiusUnit === 'm' ? 'active' : ''}`}
                  onClick={() => {
                    isEditingRadiusTextRef.current = false;
                    setRadiusUnit('m');
                    setRadiusTextDraft(
                      formatRadiusForUnit(addressRadiusMeters, 'm', isRadiusActive)
                    );
                  }}
                >
                  מ׳
                </button>
              </div>
            </div>
            {(onToggleRadiusActive || onClearAddressPin) && (
              <button
                type="button"
                className="radius-cancel-link"
                onClick={() => {
                  isEditingRadiusTextRef.current = false;
                  setRadiusSheetOpen(false);
                  if (onToggleRadiusActive) {
                    onToggleRadiusActive(false);
                  } else {
                    onClearAddressPin?.();
                  }
                }}
              >
                ביטול רדיוס
              </button>
            )}
          </div>

          <div className="radius-aligned-slider-block">
            <div className="radius-landmarks-aligned-track">
              {RADIUS_LANDMARKS.map((lm, idx) => {
                const pct = (idx / (RADIUS_LANDMARKS.length - 1)) * 100;
                const posClass =
                  idx === 0
                    ? 'edge-start'
                    : idx === RADIUS_LANDMARKS.length - 1
                      ? 'edge-end'
                      : 'mid';
                const isActiveMark =
                  lm.meters === 0
                    ? !isRadiusActive
                    : isRadiusActive &&
                      Math.abs(addressRadiusMeters - lm.meters) <= 40;
                return (
                  <button
                    key={lm.meters}
                    type="button"
                    style={{ right: `${pct}%` }}
                    className={`radius-landmark-btn aligned ${posClass} ${
                      isActiveMark ? 'active' : ''
                    }`}
                    onClick={() => {
                      isEditingRadiusTextRef.current = false;
                      applyRadiusMeters(lm.meters);
                    }}
                  >
                    {lm.label}
                  </button>
                );
              })}
            </div>

            <input
              type="range"
              dir="rtl"
              className="radius-smooth-slider"
              aria-label="סליידר רדיוס במטרים"
              min={0}
              max={1000}
              step={1}
              value={
                isRadiusActive
                  ? metersToRadiusSliderPos(addressRadiusMeters)
                  : 0
              }
              onChange={(e) => {
                isEditingRadiusTextRef.current = false;
                applyRadiusMeters(radiusSliderPosToMeters(Number(e.target.value)));
              }}
            />
          </div>

          <button
            type="button"
            className="radius-confirm-btn"
            onClick={() => setRadiusSheetOpen(false)}
          >
            אישור
          </button>
        </div>
      )}

      {/* כרטיסון תצוגה מקדימה נקי ואינטואיטיבי (מובייל + לפטופ): לחיצה על הכרטיסון פותחת כרטיס מלא, לחיצה על המפה סוגרת */}
      {peekDaycare && !radiusSheetOpen && (
        <div
          className="mobile-map-peek-card clickable-peek-card"
          role="region"
          aria-label="תצוגה מקדימה של מסגרת"
          tabIndex={0}
          onClick={() => onOpenFullProfile(peekDaycare)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpenFullProfile(peekDaycare);
            }
          }}
          onTouchStart={(e) => {
            peekTouchStartXRef.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const startX = peekTouchStartXRef.current;
            peekTouchStartXRef.current = null;
            const endX = e.changedTouches[0]?.clientX;
            if (startX === null || endX === undefined) return;
            const dx = endX - startX;
            if (Math.abs(dx) > 45 && peekNavItems.length > 1) {
              stepPeekDaycare(dx > 0 ? 1 : -1);
            }
          }}
        >
          <div className="peek-card-top-row">
            <div className="peek-card-title-group">
              {peekNavItems.length > 1 && (
                <div
                  className="peek-nav-pair"
                  role="group"
                  aria-label="מעבר בין מסגרות במפה"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    className="peek-nav-arrow"
                    aria-label="המסגרת הקודמת במפה"
                    onClick={(e) => {
                      e.stopPropagation();
                      stepPeekDaycare(-1);
                    }}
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
                    onClick={(e) => {
                      e.stopPropagation();
                      stepPeekDaycare(1);
                    }}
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

            <div className="peek-card-right-end">
              <span
                className={`peek-card-price-pill ${
                  peekDaycare.headline_price_nis === null ? 'muted' : ''
                }`}
              >
                {peekDaycare.headline_price_nis !== null
                  ? `₪${peekDaycare.headline_price_nis.toLocaleString()}`
                  : 'טרם דווח'}
              </span>
              {onToggleSaveId && (
                <button
                  type="button"
                  className={`peek-save-btn ${savedSet.has(peekDaycare.id) ? 'saved' : ''}`}
                  aria-label={
                    savedSet.has(peekDaycare.id)
                      ? 'הסרה מהמועדפים'
                      : 'שמירה במועדפים'
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSaveId(peekDaycare.id);
                  }}
                >
                  <HeartIcon filled={savedSet.has(peekDaycare.id)} size={15} />
                </button>
              )}
            </div>
          </div>

          <div className="peek-card-location-row">
            <span className="peek-meta-addr" title={peekDaycare.address}>
              📍 {peekDaycare.address}
            </span>
            {addressPin && (
              <span className="peek-dist-pill">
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

          <div className="peek-card-badges-row">
            <span className="compact-age-pill peek-age-pill">
              <span className="bidi-num">
                {formatCompactAgeRange(
                  peekDaycare.target_age_groups,
                  peekDaycare.age_group_label_he
                )}
              </span>
            </span>
            <span className="peek-license-pill">
              <span
                className={`licensing-icon ${peekDaycare.license_icon_code}`}
                title={peekDaycare.license_status_label_he}
                aria-label={peekDaycare.license_status_label_he}
              />
              <span className="peek-license-text">
                {peekDaycare.is_subsidized
                  ? 'מעון סמל'
                  : peekDaycare.license_status_label_he}
              </span>
            </span>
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
