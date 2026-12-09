import React from 'react';
import { DaycareDetailDto } from '../../services/api-client';

function buildGoogleMapsUrl(item: DaycareDetailDto): string {
  const query = item.address?.trim()
    ? `${item.name}, ${item.address}`
    : `${item.lat},${item.lon}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export interface LegacyInlineDaycareCardProps {
  item: DaycareDetailDto;
  colSpan?: number;
  sharedId: string | null;
  onOpenFullProfile: (daycare: DaycareDetailDto) => void;
  onReportForDaycare: (daycare: DaycareDetailDto) => void;
  onFlagErrorForDaycare: (daycare: DaycareDetailDto) => void;
  onShareRow: (daycare: DaycareDetailDto) => void;
}

/**
 * רכיב הכרטיס הנפתח בתוך שורת הטבלה (נשמר בריפו לשימוש עתידי אפשרי ללא עלות זמן ריצה / באנדל).
 * כיום לחיצה על שורת גן פותחת ישירות את כרטיס הגן המלא (DaycareProfileModal) לקיצור שלבים.
 */
export const LegacyInlineDaycareCard: React.FC<LegacyInlineDaycareCardProps> = ({
  item,
  colSpan = 5,
  sharedId,
  onOpenFullProfile,
  onReportForDaycare,
  onFlagErrorForDaycare,
  onShareRow,
}) => (
  <tr className="app-details-box">
    <td colSpan={colSpan}>
      <div className="inner-fields">
        {item.activity_hours_summary_he && (
          <div className="detail-row">
            <i
              className="field-icon"
              style={{
                backgroundImage: 'url(/icons/icon-clock.svg)',
              }}
            />
            <strong>שעות פעילות:&nbsp;</strong>
            <span>{item.activity_hours_summary_he}</span>
          </div>
        )}

        {item.benchmark_neighborhood_summary_he && (
          <div className="detail-row">
            <i
              className="field-icon"
              style={{
                backgroundImage: 'url(/icons/icon-info.svg)',
              }}
            />
            <strong>השוואה לסביבה:&nbsp;</strong>
            <span>{item.benchmark_neighborhood_summary_he}</span>
          </div>
        )}

        {item.yoy_trend_summary_he && (
          <div className="detail-row">
            <i
              className="field-icon"
              style={{
                backgroundImage: 'url(/icons/icon-info.svg)',
              }}
            />
            <strong>היסטוריית מחירים:&nbsp;</strong>
            <span>{item.yoy_trend_summary_he}</span>
          </div>
        )}

        {item.phone_official && (
          <div className="detail-row">
            <i
              className="field-icon"
              style={{
                backgroundImage: 'url(/icons/icon-phone.svg)',
              }}
            />
            <strong>טלפון:&nbsp;</strong>
            <a
              href={`tel:${item.phone_official}`}
              className="quick-action-link"
              onClick={(e) => e.stopPropagation()}
            >
              {item.phone_official}
            </a>
          </div>
        )}

        <div className="detail-row">
          <i
            className="field-icon"
            style={{
              backgroundImage: 'url(/icons/icon-address.svg)',
            }}
          />
          <strong>כתובת:&nbsp;</strong>
          <a
            href={buildGoogleMapsUrl(item)}
            target="_blank"
            rel="noopener noreferrer"
            className="quick-action-link"
            title="פתיחה ב-Google Maps"
            onClick={(e) => e.stopPropagation()}
          >
            {item.address} ↗
          </a>
        </div>
      </div>

      <div className="bookend">
        <button
          type="button"
          className="bookend-btn primary"
          onClick={() => onOpenFullProfile(item)}
        >
          📊 כרטיס גן מלא
        </button>
        <button
          type="button"
          className="bookend-btn"
          onClick={() => onReportForDaycare(item)}
        >
          + דווחו / עדכנו מחיר
        </button>
        <button
          type="button"
          className="bookend-btn"
          onClick={() => onFlagErrorForDaycare(item)}
        >
          🚩 מצאתם טעות?
        </button>
        <button
          type="button"
          className={`bookend-icon-btn ${sharedId === item.id ? 'copied' : ''}`}
          aria-label="שיתוף"
          title={sharedId === item.id ? 'הקישור הועתק!' : 'שיתוף קישור לגן'}
          onClick={() => onShareRow(item)}
        >
          {sharedId === item.id ? (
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
      </div>
    </td>
  </tr>
);
