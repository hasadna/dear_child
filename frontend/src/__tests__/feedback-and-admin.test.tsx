import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FeedbackModal } from '../components/shell/FeedbackModal';
import { AdminDashboardModal } from '../components/admin/AdminDashboardModal';

describe('FeedbackModal & AdminDashboardModal', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('requires selecting a feedback category and >= 5 chars before submitting anonymously', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: 'received',
          message_he: 'תודה רבה! המשוב שלך נקלט.',
        }),
        { status: 200 }
      )
    );

    render(<FeedbackModal open={true} onClose={vi.fn()} />);

    // Submit without category -> shows validation error
    fireEvent.click(screen.getByRole('button', { name: 'שליחת משוב' }));
    expect(
      screen.getByText('יש לבחור קטגוריה למשוב לפני השליחה.')
    ).toBeInTheDocument();

    // Select category, submit with too-short text -> shows validation error
    fireEvent.click(screen.getByRole('radio', { name: /תקלה באתר/ }));
    fireEvent.change(
      screen.getByPlaceholderText(
        /ספרו לנו מה עבד טוב, מה נתקע או מה כדאי להוסיף/
      ),
      { target: { value: 'קצר' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'שליחת משוב' }));
    expect(
      screen.getByText('נא להזין משוב מילולי של לפחות 5 תווים.')
    ).toBeInTheDocument();

    // Enter valid feedback and submit
    fireEvent.change(
      screen.getByPlaceholderText(
        /ספרו לנו מה עבד טוב, מה נתקע או מה כדאי להוסיף/
      ),
      { target: { value: 'כפתור החיפוש במובייל עובד מעולה אבל כדאי להגדיל' } }
    );
    fireEvent.click(screen.getByRole('button', { name: 'שליחת משוב' }));

    await waitFor(() => {
      expect(
        screen.getByText('תודה רבה! המשוב שלך נקלט.')
      ).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/feedback',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('shows SHA-256 sub_hash setup instructions when signed in but not yet in ADMIN_GOOGLE_SUB_HASHES', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          authenticated: true,
          is_admin: false,
          sub_hash:
            'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789',
          admin_configured: false,
        }),
        { status: 200 }
      )
    );

    render(<AdminDashboardModal open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(
        screen.getByText(/ADMIN_GOOGLE_SUB_HASHES/)
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(
        'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789'
      )
    ).toBeInTheDocument();
  });

  it('renders KPI cards and feedback/corrections/reports tabs for authorized admin', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/api/v1/admin/me')) {
        return new Response(
          JSON.stringify({
            authenticated: true,
            is_admin: true,
            sub_hash: 'a'.repeat(64),
            admin_configured: true,
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/admin/overview')) {
        return new Response(
          JSON.stringify({
            stats: {
              active_daycares_count: 37337,
              latest_etl_checked_at: '2026-12-09',
              active_parent_reports_count: 14,
              open_feedback_count: 1,
              open_corrections_count: 2,
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/admin/feedback')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                feedback_id: 'fb-1',
                category: 'improvement_suggestion',
                message_text: 'להוסיף פילטר שעות פתיחה',
                viewport_kind: 'mobile',
                status: 'new',
                created_at: '2026-12-10T00:00:00Z',
                updated_at: '2026-12-10T00:00:00Z',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/admin/corrections')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                request_id: 'cr-1',
                daycare_id: 'dc-1',
                daycare_name: 'גן אדמונית',
                city_name_he: 'הרצליה',
                issue_category: 'daycare_closed',
                structured_details: { details_text: 'הגן נסגר השנה' },
                status: 'pending',
                reported_month: '2026-12',
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/api/v1/admin/reports/recent')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                submission_id: 'sub-1',
                daycare_id: 'dc-1',
                daycare_name: 'גן אדמונית',
                city_name_he: 'הרצליה',
                school_year: 2027,
                age_group: '1_2',
                framework_track: 'private_full_day',
                monthly_list_price_nis: 4800,
                reported_month: '2026-12',
                source_type: 'parent_google_oidc',
                is_flagged_hidden: false,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    render(<AdminDashboardModal open={true} onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('37,337')).toBeInTheDocument();
      expect(screen.getByText('להוסיף פילטר שעות פתיחה')).toBeInTheDocument();
    });

    // Switch to corrections tab
    fireEvent.click(screen.getByRole('tab', { name: /מצאתם טעות/ }));
    expect(screen.getByText('הגן נסגר השנה')).toBeInTheDocument();

    // Switch to reports tab
    fireEvent.click(screen.getByRole('tab', { name: /דיווחי מחירים/ }));
    expect(screen.getByText(/₪4,800/)).toBeInTheDocument();

    // Back to feedback tab -> verify search, edit, and 2-step delete controls exist
    fireEvent.click(screen.getByRole('tab', { name: /משובים והצעות/ }));
    expect(screen.getByLabelText('חיפוש חופשי במשובים')).toBeInTheDocument();
    expect(screen.getByLabelText('מיון משובים')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /סמן כהושלם/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /עריכה/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /מחיקה/ })).toBeInTheDocument();
  });
});
