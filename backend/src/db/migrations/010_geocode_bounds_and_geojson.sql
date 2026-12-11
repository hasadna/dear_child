-- ============================================================================
-- Migration 010: Geocode BoundingBox & Simplified GeoJSON Boundaries (0 NIS)
-- פרויקט "ילדי היקר" (hasadna/dear_child) — תמיכה בגבולות עיר/שכונה ותוואי רחוב
-- ============================================================================

-- הוספת עמודות אופציונליות למטמון הגיאוקודינג הקיים (public.geocode_cache)
-- לשמירת תיבת הגבולות (bbox: [[south, west], [north, east]]) והגיאומטריה המפושטת
-- (Polygon / MultiPolygon לעיר ושכונה, LineString / MultiLineString לרחוב)
-- המתקבלות מ-Nominatim OpenStreetMap בעלות 0 ₪ וללא חשיפת מידע אישי.

ALTER TABLE public.geocode_cache
    ADD COLUMN IF NOT EXISTS bbox JSONB,
    ADD COLUMN IF NOT EXISTS geojson JSONB;

COMMENT ON COLUMN public.geocode_cache.bbox IS
    'תיבת גבולות גיאוגרפית בפורמט [[southLat, westLng], [northLat, eastLng]] למיקוד מדויק של המפה';

COMMENT ON COLUMN public.geocode_cache.geojson IS
    'גיאומטריית GeoJSON מפושטת (Polygon / MultiPolygon / LineString / MultiLineString) להדגשת גבול יישוב, שכונה או רחוב במפה';
