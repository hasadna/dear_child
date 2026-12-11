import React from 'react';
import { AutocompleteLocationDto } from '../../services/api-client';
import {
  clearRecentSearches,
  loadRecentSearches,
} from '../../utils/discovery-helpers';
import { kindBadgeLabel } from './FiltersBar';

interface QuickCityPreset {
  label: string;
  cityCode: number;
  lat: number;
  lon: number;
}

const QUICK_CITIES: QuickCityPreset[] = [
  { label: 'תל אביב - יפו', cityCode: 5000, lat: 32.0853, lon: 34.7818 },
  { label: 'ירושלים', cityCode: 3000, lat: 31.7683, lon: 35.2137 },
  { label: 'חיפה', cityCode: 4000, lat: 32.794, lon: 34.9896 },
  { label: 'ראשון לציון', cityCode: 8300, lat: 31.973, lon: 34.7925 },
  { label: 'פתח תקווה', cityCode: 7900, lat: 32.084, lon: 34.8878 },
  { label: 'נתניה', cityCode: 7400, lat: 32.3215, lon: 34.8532 },
  { label: 'אשדוד', cityCode: 70, lat: 31.8044, lon: 34.6553 },
  { label: 'באר שבע', cityCode: 9000, lat: 31.253, lon: 34.7915 },
  { label: 'חולון', cityCode: 6600, lat: 32.0158, lon: 34.7874 },
  { label: 'רמת גן', cityCode: 8600, lat: 32.0684, lon: 34.8248 },
];

interface HomeLandingViewProps {
  totalDaycaresCount: number;
  isLoadingDaycares: boolean;
  isLocatingUser: boolean;
  recentSearchesVersion?: number;
  onOpenSearchModal: () => void;
  onOpenFiltersModal: () => void;
  onRequestUserLocation: () => void;
  onSelectQuickLocation: (item: AutocompleteLocationDto) => void;
  onEnterMapDirectly: () => void;
  onOpenReportModal: () => void;
  onRecentSearchesChange?: () => void;
}

/**
 * מסך בית נקי ודף נחיתה רך של "ילדי היקר":
 * מאפשר חיפוש מיידי של כתובת/שכונה/עיר/גן, איתור גנים בסביבה, חזרה לחיפושים אחרונים,
 * קיצורי ערים מרכזיות, או כניסה ישירה למפה הארצית.
 */
export const HomeLandingView: React.FC<HomeLandingViewProps> = ({
  totalDaycaresCount,
  isLoadingDaycares,
  isLocatingUser,
  recentSearchesVersion = 0,
  onOpenSearchModal,
  onOpenFiltersModal,
  onRequestUserLocation,
  onSelectQuickLocation,
  onEnterMapDirectly,
  onOpenReportModal,
  onRecentSearchesChange,
}) => {
  void recentSearchesVersion;
  const recentSearches = loadRecentSearches().slice(0, 6);

  const handleClearRecentFromHome = () => {
    clearRecentSearches();
    onRecentSearchesChange?.();
  };

  return (
    <div className="home-landing-view" aria-label="מסך הבית — ילדי היקר">
      <section className="home-hero-band">
        <div className="home-hero-inner">
          <h1 className="home-hero-title">מצאו גן או מעון יום</h1>
          <p className="home-hero-subtitle">
            מחירי אמת מדיווחי הורים וסטטוס רישוי רשמי לכלל המסגרות בישראל
          </p>

          {/* קפסולת חיפוש מרכזית שפותחת ישירות את חלונית החיפוש והסינון */}
          <div className="home-search-capsule">
            <button
              type="button"
              className="home-search-trigger"
              onClick={onOpenSearchModal}
              aria-label="חיפוש כתובת, רחוב, שכונה, עיר, שם גן או סמל מוסד"
            >
              <svg
                className="home-search-icon"
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <line x1="21" y1="21" x2="16.65" y2="16.65" />
              </svg>
              <span className="home-search-placeholder">
                חיפוש כתובת, רחוב, שכונה, עיר או שם גן...
              </span>
            </button>

            <button
              type="button"
              className="home-filter-trigger"
              aria-label="פתיחת סינון מסגרות"
              title="סינון מתקדם"
              onClick={onOpenFiltersModal}
            >
              <svg
                width="19"
                height="19"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <line x1="4" y1="6" x2="20" y2="6" />
                <circle cx="9" cy="6" r="2.2" fill="#ffffff" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <circle cx="15" cy="12" r="2.2" fill="#ffffff" />
                <line x1="4" y1="18" x2="20" y2="18" />
                <circle cx="10" cy="18" r="2.2" fill="#ffffff" />
              </svg>
            </button>
          </div>

          <div className="home-hero-quick-actions">
            <button
              type="button"
              className="home-quick-action-btn primary"
              onClick={onRequestUserLocation}
              disabled={isLocatingUser}
            >
              <span aria-hidden="true">🎯</span>
              <span>{isLocatingUser ? 'מאתר מיקום...' : 'גנים בסביבתי'}</span>
            </button>
            <button
              type="button"
              className="home-quick-action-btn secondary"
              onClick={onEnterMapDirectly}
            >
              <span aria-hidden="true">🗺️</span>
              <span>מפה</span>
            </button>
          </div>
        </div>
      </section>

      <div className="home-content-container">
        {recentSearches.length > 0 && (
          <section className="home-section-block" aria-label="חיפושים אחרונים">
            <div className="home-section-header-row">
              <h2 className="home-section-heading">חיפושים אחרונים</h2>
              <button
                type="button"
                className="usf-recent-clear-btn"
                aria-label="ניקוי חיפושים אחרונים"
                onClick={handleClearRecentFromHome}
              >
                ניקוי
              </button>
            </div>
            <div className="home-chips-row">
              {recentSearches.map((rec, idx) => (
                <button
                  key={`${rec.label_he}-${idx}`}
                  type="button"
                  className="home-recent-chip"
                  onClick={() => onSelectQuickLocation(rec)}
                >
                  <span>{rec.label_he}</span>
                  <span
                    className={`usf-kind-tag kind-${
                      rec.matched_by === 'symbol' ? 'symbol' : rec.kind
                    }`}
                  >
                    {kindBadgeLabel(rec)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="home-section-block" aria-label="ערים מרכזיות">
          <h2 className="home-section-heading">קפיצה מהירה לערים מרכזיות</h2>
          <div className="home-chips-row">
            {QUICK_CITIES.map((c) => (
              <button
                key={c.cityCode}
                type="button"
                className="home-city-chip"
                onClick={() =>
                  onSelectQuickLocation({
                    kind: 'city',
                    label_he: c.label,
                    sublabel_he: 'יישוב',
                    city_code: c.cityCode,
                    lat: c.lat,
                    lon: c.lon,
                  })
                }
              >
                📍 {c.label}
              </button>
            ))}
          </div>
        </section>

        <section
          className="home-highlights-grid"
          aria-label="מה תמצאו בילדי היקר"
        >
          <button
            type="button"
            className="home-highlight-card home-highlight-cta"
            onClick={onOpenReportModal}
          >
            <span className="home-highlight-icon" aria-hidden="true">
              ➕
            </span>
            <div>
              <strong className="home-highlight-title">
                מכירים מחיר של גן?
              </strong>
              <p className="home-highlight-desc">
                הוסיפו דיווח אנונימי ב-30 שניות ועזרו להורים באזור
              </p>
            </div>
          </button>

          <div className="home-highlight-card">
            <span className="home-highlight-icon" aria-hidden="true">
              🏛️
            </span>
            <div>
              <strong className="home-highlight-title">
                {isLoadingDaycares && totalDaycaresCount === 0
                  ? '37,000+ מסגרות מפוקחות'
                  : `${totalDaycaresCount.toLocaleString()} מסגרות במאגר`}
              </strong>
              <p className="home-highlight-desc">
                מוצלב ממרשמי משרד החינוך, משרד העבודה והרשויות המקומיות
              </p>
            </div>
          </div>

          <div className="home-highlight-card">
            <span className="home-highlight-icon" aria-hidden="true">
              💰
            </span>
            <div>
              <strong className="home-highlight-title">
                שקיפות מחירים 100% אנונימית
              </strong>
              <p className="home-highlight-desc">
                השוואת מחירי אמת מהורים מול תעריפי פיקוח וממוצע השכונה
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
