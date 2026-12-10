import React, { useEffect, useRef, useState } from 'react';
import { DaycareDetailDto } from '../../services/api-client';
import {
  buildSavedListShareUrl,
  computeDistanceMeters,
  formatDistanceAndWalkHe,
  GeoReferencePoint,
} from '../../utils/discovery-helpers';
import { formatCompactAgeRange } from '../shell/DaycareListTable';
import { useModalDismiss } from '../shell/useModalDismiss';

interface DaycareCompareModalProps {
  open: boolean;
  daycares: DaycareDetailDto[];
  cityMedianPriceNis: number | null;
  referencePoint?: GeoReferencePoint | null;
  onClose: () => void;
  onRemoveDaycare: (id: string) => void;
  onOpenFullProfile: (daycare: DaycareDetailDto) => void;
}

function formatTriStateIcon(val?: 'yes' | 'no' | 'unknown'): {
  text: string;
  tone: 'yes' | 'no' | 'muted';
  title: string;
} {
  if (val === 'yes') return { text: '✓', tone: 'yes', title: 'כן' };
  if (val === 'no') return { text: '✗', tone: 'no', title: 'לא' };
  return { text: '—', tone: 'muted', title: 'טרם דווח' };
}

function formatCompactLicenseLabel(dc: DaycareDetailDto): string {
  if (dc.has_active_stop_order || dc.license_status === 'stop_order_active') {
    return 'צו הפסקה';
  }
  if (dc.is_subsidized || dc.license_status === 'symbol_recognized') {
    return 'מעון סמל';
  }
  if (dc.license_icon_code === 'valid') return 'רישיון בתוקף';
  if (dc.license_icon_code === 'in_progress') return 'בתהליך רישוי';
  return 'במרשם רשמי';
}

/**
 * חלון השוואת מסגרות זה לצד זה (2 עד 4 מסגרות) — מעוצב בשפה הזהה לשאר חלונות האתר:
 * - כותרת קבועה עם אייקון שיתוף קומפקטי וכפתור סגירה ✕
 * - עמודת קריטריונים צרה ודביקה מימין (74px במובייל, 104px בדסקטופ)
 * - רקע לבן נקי, שורות זברה עדינות, תגיות רישוי קומפקטיות ואייקוני ✓/✗ תואמי כרטיס הגן
 */
export const DaycareCompareModal: React.FC<DaycareCompareModalProps> = ({
  open,
  daycares,
  cityMedianPriceNis,
  referencePoint,
  onClose,
  onRemoveDaycare,
  onOpenFullProfile,
}) => {
  const [copiedList, setCopiedList] = useState(false);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const [hScrollState, setHScrollState] = useState<{
    scrollable: boolean;
    thumbPct: number;
    offsetPct: number;
  }>({ scrollable: false, thumbPct: 100, offsetPct: 0 });

  useModalDismiss(open, onClose);

  const comparedItems = daycares.slice(0, 5);

  useEffect(() => {
    if (!open) return;
    const el = scrollWrapRef.current;
    if (!el) return;

    const updateScrollIndicator = () => {
      const { scrollWidth, clientWidth, scrollLeft } = el;
      const maxScroll = scrollWidth - clientWidth;
      if (maxScroll <= 4 || scrollWidth <= 0) {
        setHScrollState({ scrollable: false, thumbPct: 100, offsetPct: 0 });
        return;
      }
      const thumbPct = Math.max(18, Math.min(92, (clientWidth / scrollWidth) * 100));
      const progress = Math.min(1, Math.max(0, Math.abs(scrollLeft) / maxScroll));
      const offsetPct = progress * (100 - thumbPct);
      setHScrollState({ scrollable: true, thumbPct, offsetPct });
    };

    updateScrollIndicator();
    el.addEventListener('scroll', updateScrollIndicator, { passive: true });
    window.addEventListener('resize', updateScrollIndicator);
    const rafId = window.requestAnimationFrame(updateScrollIndicator);

    return () => {
      el.removeEventListener('scroll', updateScrollIndicator);
      window.removeEventListener('resize', updateScrollIndicator);
      window.cancelAnimationFrame(rafId);
    };
  }, [open, comparedItems.length]);

  if (!open) return null;

  const handleShareCompareList = async () => {
    const shareUrl = buildSavedListShareUrl(
      window.location.origin,
      comparedItems.map((d) => d.id)
    );
    if (navigator.share) {
      try {
        await navigator.share({
          title: `השוואת ${comparedItems.length} מסגרות — ילדי היקר`,
          text: `השוואת הגנים ששמרנו ב"ילדי היקר": ${comparedItems.map((d) => d.name).join(', ')}`,
          url: shareUrl,
        });
        return;
      } catch {
        // cancelled
      }
    }
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopiedList(true);
      setTimeout(() => setCopiedList(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="app-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="השוואת מסגרות זה לצד זה"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="wizard-modal-card menu-modal-card compare-modal-card">
        <div className="menu-modal-header compare-modal-header">
          <h2 className="wizard-title compare-modal-title">
            ⚖️ השוואת מסגרות ({comparedItems.length})
          </h2>
          <div className="compare-header-actions">
            {comparedItems.length > 0 && (
              <button
                type="button"
                className={`profile-share-icon-btn compare-share-icon-btn ${copiedList ? 'copied' : ''}`}
                aria-label="שיתוף רשימת ההשוואה"
                title={copiedList ? 'הקישור הועתק!' : 'שיתוף רשימת ההשוואה'}
                onClick={handleShareCompareList}
              >
                {copiedList ? (
                  '✓'
                ) : (
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="18" cy="5" r="3" />
                    <circle cx="6" cy="12" r="3" />
                    <circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                )}
              </button>
            )}
            <button
              type="button"
              className="modal-close-x-top"
              aria-label="סגירת חלון ההשוואה"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="menu-modal-scroll-body compare-modal-body">
          {comparedItems.length === 0 ? (
            <div className="compare-empty-state">
              <p>
                סמנו מסגרות עם כפתור הלב (♡) ברשימה או בכרטיס הגן כדי להשוות
                ביניהן כאן זה לצד זה.
              </p>
            </div>
          ) : (
            <div className="compare-table-scroll-wrap" ref={scrollWrapRef}>
              <table className="compare-matrix-table">
                <thead>
                  <tr>
                    <th scope="col" className="compare-sticky-col compare-corner-th">
                      פרט
                    </th>
                    {comparedItems.map((dc) => (
                      <th scope="col" key={dc.id} className="compare-daycare-col">
                        <div className="compare-col-header">
                          <button
                            type="button"
                            className="compare-remove-x-btn"
                            aria-label={`הסרת ${dc.name} מההשוואה`}
                            title="הסרה מההשוואה"
                            onClick={() => onRemoveDaycare(dc.id)}
                          >
                            ✕
                          </button>
                          <button
                            type="button"
                            className="compare-open-name-btn"
                            title="פתיחת כרטיס גן מלא"
                            onClick={() => onOpenFullProfile(dc)}
                          >
                            {dc.name}
                          </button>
                          <span className="compare-col-city">{dc.address}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      💰 מחיר
                    </th>
                    {comparedItems.map((dc) => {
                      const diffPct =
                        !dc.is_subsidized &&
                        dc.headline_price_nis !== null &&
                        cityMedianPriceNis &&
                        cityMedianPriceNis > 0
                          ? Math.round(
                              ((dc.headline_price_nis - cityMedianPriceNis) /
                                cityMedianPriceNis) *
                                100
                            )
                          : null;
                      return (
                        <td key={dc.id}>
                          <strong
                            className={`compare-price-val ${dc.headline_price_nis === null ? 'muted' : ''}`}
                          >
                            {dc.headline_price_nis !== null
                              ? `₪${dc.headline_price_nis.toLocaleString()}`
                              : 'טרם דווח'}
                          </strong>
                          {diffPct !== null && (
                            <div
                              className={`compare-price-diff ${
                                diffPct <= 0 ? 'cheaper' : 'pricier'
                              }`}
                            >
                              {diffPct === 0
                                ? 'כחציון האזור'
                                : diffPct < 0
                                  ? `↓ ${Math.abs(diffPct)}% מהחציון`
                                  : `↑ +${diffPct}% מהחציון`}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>

                  {referencePoint && (
                    <tr>
                      <th scope="row" className="compare-sticky-col">
                        📍 מרחק
                      </th>
                      {comparedItems.map((dc) => (
                        <td key={dc.id} className="compare-distance-cell">
                          {formatDistanceAndWalkHe(
                            computeDistanceMeters(
                              referencePoint.lat,
                              referencePoint.lon,
                              dc.lat,
                              dc.lon
                            )
                          )}
                        </td>
                      ))}
                    </tr>
                  )}

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      🏛️ רישוי
                    </th>
                    {comparedItems.map((dc) => (
                      <td key={dc.id}>
                        <span
                          className={`compare-license-pill ${dc.license_icon_code}`}
                          title={dc.license_status_label_he}
                        >
                          {formatCompactLicenseLabel(dc)}
                        </span>
                        {dc.is_subsidized && (
                          <div className="compare-sub-note">מסובסד</div>
                        )}
                        {dc.has_official_sanction && (
                          <div className="compare-warn-note">⚠️ עיצום כספי</div>
                        )}
                      </td>
                    ))}
                  </tr>

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      👶 גילאים
                    </th>
                    {comparedItems.map((dc) => (
                      <td key={dc.id}>
                        <span className="compact-age-pill">
                          {formatCompactAgeRange(
                            dc.target_age_groups,
                            dc.age_group_label_he
                          )}
                        </span>
                      </td>
                    ))}
                  </tr>

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      🕒 שעות
                    </th>
                    {comparedItems.map((dc) => (
                      <td key={dc.id}>
                        <div
                          className={
                            dc.activity_hours_summary_he
                              ? 'compare-hours-val'
                              : 'compare-tri-muted'
                          }
                        >
                          {dc.activity_hours_summary_he || '—'}
                        </div>
                        {dc.includes_friday !== undefined && (
                          <div className="compare-sub-note">
                            {dc.includes_friday ? 'כולל שישי' : 'ללא שישי'}
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      🍽️ הזנה
                    </th>
                    {comparedItems.map((dc) => {
                      const val =
                        dc.includes_nutrition === true
                          ? 'yes'
                          : dc.includes_nutrition === false
                            ? 'no'
                            : 'unknown';
                      const cell = formatTriStateIcon(val);
                      return (
                        <td
                          key={dc.id}
                          className={`compare-tri-${cell.tone}`}
                          title={cell.title}
                        >
                          {cell.text}
                        </td>
                      );
                    })}
                  </tr>

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      🛡️ ממ״ד / מקלט
                    </th>
                    {comparedItems.map((dc) => {
                      const cell = formatTriStateIcon(dc.shelter_status);
                      return (
                        <td
                          key={dc.id}
                          className={`compare-tri-${cell.tone}`}
                          title={cell.title}
                        >
                          {cell.text}
                        </td>
                      );
                    })}
                  </tr>

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      📹 מצלמות
                    </th>
                    {comparedItems.map((dc) => {
                      const isOnly36 =
                        dc.target_age_groups.length > 0 &&
                        dc.target_age_groups.every((g) => g === '3_6');
                      if (isOnly36) {
                        return (
                          <td
                            key={dc.id}
                            className="compare-tri-muted"
                            title="חוק המצלמות חל על גילאי 0–3 בלבד"
                          >
                            לא חל
                          </td>
                        );
                      }
                      const cell = formatTriStateIcon(dc.cameras_0_3_status);
                      return (
                        <td
                          key={dc.id}
                          className={`compare-tri-${cell.tone}`}
                          title={cell.title}
                        >
                          {cell.text}
                        </td>
                      );
                    })}
                  </tr>

                  <tr>
                    <th scope="row" className="compare-sticky-col">
                      📞 טלפון
                    </th>
                    {comparedItems.map((dc) => (
                      <td key={dc.id}>
                        {dc.phone_official ? (
                          <a
                            href={`tel:${dc.phone_official}`}
                            className="quick-action-link compare-phone-link"
                          >
                            {dc.phone_official}
                          </a>
                        ) : (
                          <span className="compare-tri-muted">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          {hScrollState.scrollable && (
            <div
              className="compare-hscroll-bar-wrap"
              aria-hidden="true"
            >
              <div className="compare-hscroll-track">
                <div
                  className="compare-hscroll-thumb"
                  style={{
                    width: `${hScrollState.thumbPct}%`,
                    right: `${hScrollState.offsetPct}%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
