import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AdminCorrectionDto,
  AdminMeDto,
  AdminOverviewDto,
  AdminRecentReportDto,
  SiteFeedbackCategory,
  SiteFeedbackDto,
  SiteFeedbackStatus,
  authenticateGoogleForAdmin,
  deleteAdminCorrection,
  deleteAdminFeedback,
  fetchAdminCorrections,
  fetchAdminFeedback,
  fetchAdminMe,
  fetchAdminOverview,
  fetchAdminRecentReports,
  setAdminReportHidden,
  updateAdminCorrectionStatus,
  updateAdminFeedback,
  verifyAdminBenchmarks,
} from '../../services/api-client';
import { useModalDismiss } from '../shell/useModalDismiss';

interface AdminDashboardModalProps {
  open: boolean;
  onClose: () => void;
}

const FEEDBACK_CATEGORY_LABELS: Record<SiteFeedbackCategory, string> = {
  site_bug: '🐞 תקלה באתר',
  improvement_suggestion: '💡 הצעה לשיפור',
  question_or_feature: '✨ שאלה / פיצ׳ר',
  general_other: '💬 משוב כללי',
};

const FEEDBACK_STATUS_LABELS: Record<SiteFeedbackStatus, string> = {
  new: 'חדש',
  resolved: 'הושלם',
  archived: 'ארכיון',
};

const VIEWPORT_LABELS: Record<string, string> = {
  mobile: '📱 מובייל',
  tablet: '📋 טאבלט',
  desktop: '💻 מחשב',
  unknown: '🌐 לא ידוע',
};

const CORRECTION_CATEGORY_LABELS: Record<string, string> = {
  wrong_price_outlier: 'מחיר שגוי / חריג',
  daycare_closed: 'מסגרת סגורה',
  wrong_address_or_location: 'כתובת / מיקום שגוי',
  wrong_license_status: 'סטטוס רישוי שגוי',
  other_factual_error: 'טעות עובדתית אחרת',
};

const CORRECTION_STATUS_LABELS: Record<string, string> = {
  pending: 'פתוח',
  resolved: 'טופל',
  rejected: 'נדחה',
};

const STATUS_SORT_ORDER: Record<string, number> = {
  new: 0,
  pending: 0,
  resolved: 1,
  archived: 2,
  rejected: 2,
};

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const escapeCell = (val: string) => {
    const s = String(val ?? '');
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const csv =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  open,
  onClose,
}) => {
  const [me, setMe] = useState<AdminMeDto | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [copiedHash, setCopiedHash] = useState(false);

  const [activeTab, setActiveTab] = useState<
    'feedback' | 'corrections' | 'reports'
  >('feedback');
  const [overview, setOverview] = useState<AdminOverviewDto | null>(null);
  const [feedbackItems, setFeedbackItems] = useState<SiteFeedbackDto[]>([]);
  const [correctionItems, setCorrectionItems] = useState<AdminCorrectionDto[]>(
    []
  );
  const [recentReports, setRecentReports] = useState<AdminRecentReportDto[]>(
    []
  );
  const [loadingData, setLoadingData] = useState(false);
  const [verifyingBenchmarks, setVerifyingBenchmarks] = useState(false);

  // פילטרים ומיון — משובים
  const [fbSearch, setFbSearch] = useState('');
  const [fbCatFilter, setFbCatFilter] = useState<SiteFeedbackCategory | ''>('');
  const [fbStatusFilter, setFbStatusFilter] = useState<SiteFeedbackStatus | ''>(
    ''
  );
  const [fbViewportFilter, setFbViewportFilter] = useState<string>('');
  const [fbSort, setFbSort] = useState<
    'newest' | 'oldest' | 'status' | 'category'
  >('newest');

  // עריכה ומחיקה מקומית של משוב
  const [editingFbId, setEditingFbId] = useState<string | null>(null);
  const [editFbCategory, setEditFbCategory] =
    useState<SiteFeedbackCategory>('improvement_suggestion');
  const [editFbText, setEditFbText] = useState('');
  const [editFbError, setEditFbError] = useState<string | null>(null);
  const [savingEditFb, setSavingEditFb] = useState(false);
  const [confirmDeleteFbId, setConfirmDeleteFbId] = useState<string | null>(
    null
  );

  // פילטרים ומיון — מצאתם טעות?
  const [corrSearch, setCorrSearch] = useState('');
  const [corrStatusFilter, setCorrStatusFilter] = useState<
    'pending' | 'resolved' | 'rejected' | ''
  >('');
  const [corrCatFilter, setCorrCatFilter] = useState('');
  const [corrSort, setCorrSort] = useState<'newest' | 'oldest' | 'status' | 'name'>(
    'newest'
  );
  const [confirmDeleteCorrId, setConfirmDeleteCorrId] = useState<string | null>(
    null
  );

  // פילטרים ומיון — דיווחי מחירים
  const [repSearch, setRepSearch] = useState('');
  const [repVisFilter, setRepVisFilter] = useState<'all' | 'active' | 'hidden'>(
    'all'
  );
  const [repSort, setRepSort] = useState<
    'newest' | 'price_desc' | 'price_asc' | 'name'
  >('newest');

  useModalDismiss(open, onClose);

  const loadAdminData = useCallback(async () => {
    setLoadingData(true);
    const [ov, fb, corr, reps] = await Promise.all([
      fetchAdminOverview(),
      fetchAdminFeedback(),
      fetchAdminCorrections(),
      fetchAdminRecentReports(),
    ]);
    setOverview(ov);
    setFeedbackItems(fb);
    setCorrectionItems(corr);
    setRecentReports(reps);
    setLoadingData(false);
  }, []);

  const checkAuth = useCallback(async () => {
    setLoadingAuth(true);
    const status = await fetchAdminMe();
    setMe(status);
    setLoadingAuth(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    void checkAuth();
  }, [open, checkAuth]);

  useEffect(() => {
    if (!open || !me?.is_admin) return;
    void loadAdminData();
  }, [open, me?.is_admin, loadAdminData]);

  // רשימות מסוננות וממוינות
  const visibleFeedback = useMemo(() => {
    const q = fbSearch.trim().toLowerCase();
    const filtered = feedbackItems.filter((item) => {
      if (fbCatFilter && item.category !== fbCatFilter) return false;
      if (fbStatusFilter && item.status !== fbStatusFilter) return false;
      if (fbViewportFilter && item.viewport_kind !== fbViewportFilter)
        return false;
      if (q && !item.message_text.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (fbSort === 'oldest') return a.created_at.localeCompare(b.created_at);
      if (fbSort === 'status') {
        const diff =
          (STATUS_SORT_ORDER[a.status] ?? 9) -
          (STATUS_SORT_ORDER[b.status] ?? 9);
        return diff !== 0 ? diff : b.created_at.localeCompare(a.created_at);
      }
      if (fbSort === 'category') {
        const diff = a.category.localeCompare(b.category);
        return diff !== 0 ? diff : b.created_at.localeCompare(a.created_at);
      }
      return b.created_at.localeCompare(a.created_at);
    });
  }, [
    feedbackItems,
    fbSearch,
    fbCatFilter,
    fbStatusFilter,
    fbViewportFilter,
    fbSort,
  ]);

  const visibleCorrections = useMemo(() => {
    const q = corrSearch.trim().toLowerCase();
    const filtered = correctionItems.filter((item) => {
      if (corrStatusFilter && item.status !== corrStatusFilter) return false;
      if (corrCatFilter && item.issue_category !== corrCatFilter) return false;
      if (q) {
        const hay = [
          item.daycare_name || '',
          item.city_name_he || '',
          String(item.structured_details?.details_text || ''),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (corrSort === 'oldest')
        return a.reported_month.localeCompare(b.reported_month);
      if (corrSort === 'status') {
        return (
          (STATUS_SORT_ORDER[a.status] ?? 9) -
          (STATUS_SORT_ORDER[b.status] ?? 9)
        );
      }
      if (corrSort === 'name') {
        return (a.daycare_name || '').localeCompare(
          b.daycare_name || '',
          'he'
        );
      }
      return b.reported_month.localeCompare(a.reported_month);
    });
  }, [
    correctionItems,
    corrSearch,
    corrStatusFilter,
    corrCatFilter,
    corrSort,
  ]);

  const visibleReports = useMemo(() => {
    const q = repSearch.trim().toLowerCase();
    const filtered = recentReports.filter((item) => {
      if (repVisFilter === 'active' && item.is_flagged_hidden) return false;
      if (repVisFilter === 'hidden' && !item.is_flagged_hidden) return false;
      if (q) {
        const hay = `${item.daycare_name} ${item.city_name_he}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...filtered].sort((a, b) => {
      if (repSort === 'price_desc')
        return b.monthly_list_price_nis - a.monthly_list_price_nis;
      if (repSort === 'price_asc')
        return a.monthly_list_price_nis - b.monthly_list_price_nis;
      if (repSort === 'name')
        return a.daycare_name.localeCompare(b.daycare_name, 'he');
      return b.reported_month.localeCompare(a.reported_month);
    });
  }, [recentReports, repSearch, repVisFilter, repSort]);

  if (!open) return null;

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    const res = await authenticateGoogleForAdmin();
    setSigningIn(false);
    if (!res.ok) {
      setAuthError(res.message_he || 'האימות נכשל.');
      return;
    }
    await checkAuth();
  };

  const handleCopyHash = async () => {
    if (!me?.sub_hash) return;
    try {
      await navigator.clipboard.writeText(me.sub_hash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleFeedbackStatusChange = async (
    id: string,
    nextStatus: SiteFeedbackStatus
  ) => {
    const ok = await updateAdminFeedback(id, { status: nextStatus });
    if (ok) {
      setFeedbackItems((prev) =>
        prev.map((item) =>
          item.feedback_id === id ? { ...item, status: nextStatus } : item
        )
      );
      void fetchAdminOverview().then(setOverview);
    }
  };

  const startEditFeedback = (fb: SiteFeedbackDto) => {
    setEditingFbId(fb.feedback_id);
    setEditFbCategory(fb.category);
    setEditFbText(fb.message_text);
    setEditFbError(null);
    setConfirmDeleteFbId(null);
  };

  const saveEditFeedback = async (id: string) => {
    const trimmed = editFbText.trim();
    if (trimmed.length < 5) {
      setEditFbError('טקסט המשוב חייב להכיל לפחות 5 תווים.');
      return;
    }
    setSavingEditFb(true);
    const ok = await updateAdminFeedback(id, {
      category: editFbCategory,
      message_text: trimmed,
    });
    setSavingEditFb(false);
    if (ok) {
      setFeedbackItems((prev) =>
        prev.map((item) =>
          item.feedback_id === id
            ? { ...item, category: editFbCategory, message_text: trimmed }
            : item
        )
      );
      setEditingFbId(null);
    } else {
      setEditFbError('שמירת העריכה נכשלה. נסו שוב.');
    }
  };

  const handleDeleteFeedback = async (id: string) => {
    const ok = await deleteAdminFeedback(id);
    if (ok) {
      setFeedbackItems((prev) => prev.filter((item) => item.feedback_id !== id));
      setConfirmDeleteFbId(null);
      void fetchAdminOverview().then(setOverview);
    }
  };

  const handleCorrectionStatusChange = async (
    id: string,
    nextStatus: 'pending' | 'resolved' | 'rejected'
  ) => {
    const ok = await updateAdminCorrectionStatus(id, nextStatus);
    if (ok) {
      setCorrectionItems((prev) =>
        prev.map((item) =>
          item.request_id === id ? { ...item, status: nextStatus } : item
        )
      );
      void fetchAdminOverview().then(setOverview);
    }
  };

  const handleDeleteCorrection = async (id: string) => {
    const ok = await deleteAdminCorrection(id);
    if (ok) {
      setCorrectionItems((prev) =>
        prev.filter((item) => item.request_id !== id)
      );
      setConfirmDeleteCorrId(null);
      void fetchAdminOverview().then(setOverview);
    }
  };

  const handleToggleReportHidden = async (
    id: string,
    currentlyHidden: boolean
  ) => {
    const ok = await setAdminReportHidden(id, !currentlyHidden);
    if (ok) {
      setRecentReports((prev) =>
        prev.map((item) =>
          item.submission_id === id
            ? { ...item, is_flagged_hidden: !currentlyHidden }
            : item
        )
      );
      void fetchAdminOverview().then(setOverview);
    }
  };

  const handleExportFeedbackCsv = () => {
    downloadCsv(
      'dear-child-feedback.csv',
      ['תאריך', 'קטגוריה', 'סטטוס', 'תצוגה', 'משוב'],
      visibleFeedback.map((f) => [
        f.created_at.slice(0, 16).replace('T', ' '),
        FEEDBACK_CATEGORY_LABELS[f.category] || f.category,
        FEEDBACK_STATUS_LABELS[f.status] || f.status,
        f.viewport_kind,
        f.message_text,
      ])
    );
  };

  const handleExportCorrectionsCsv = () => {
    downloadCsv(
      'dear-child-corrections.csv',
      ['חודש', 'גן', 'יישוב', 'קטגוריה', 'סטטוס', 'פרטים'],
      visibleCorrections.map((c) => [
        c.reported_month,
        c.daycare_name || c.daycare_id,
        c.city_name_he || '',
        CORRECTION_CATEGORY_LABELS[c.issue_category] || c.issue_category,
        CORRECTION_STATUS_LABELS[c.status] || c.status,
        String(c.structured_details?.details_text || ''),
      ])
    );
  };

  return (
    <div
      className="app-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`wizard-modal-card ${
          me?.is_admin ? 'admin-dashboard-card' : 'admin-login-card'
        }`}
      >
        {/* סרגל כותרת ממותג בצבעי האתר */}
        <div className="admin-brand-header">
          <div className="admin-brand-title-group">
            <img src="/icons/logo-header.svg" alt="" width={28} height={30} />
            <div>
              <h2 id="admin-modal-title" className="admin-header-h2">
                מסך ניהול — ילדי היקר
              </h2>
              <span className="admin-header-sub">
                ניהול משובים, בקרת נתונים ודיווחי הורים
              </span>
            </div>
          </div>
          <div className="admin-header-actions">
            {me?.is_admin && (
              <button
                type="button"
                className="admin-refresh-btn"
                onClick={() => void loadAdminData()}
                disabled={loadingData}
                title="רענון נתונים"
              >
                ⟳ רענון
              </button>
            )}
            <button
              type="button"
              className="admin-close-btn"
              aria-label="סגירת מסך ניהול"
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>

        <div className="admin-body-pad">
          {loadingAuth ? (
            <div className="admin-center-state">
              <span className="list-loading-spinner" aria-hidden="true" />
              <span>בודק הרשאות גישה...</span>
            </div>
          ) : !me?.authenticated ? (
            <div className="admin-auth-gate">
              <div className="admin-auth-icon" aria-hidden="true">
                🛡️
              </div>
              <h3 className="admin-auth-heading">כניסה למורשי ניהול</h3>
              <p className="admin-auth-desc">
                הגישה למסך הניהול מאומתת באמצעות חשבון Google מורשה בלבד.
              </p>
              <div className="feedback-privacy-pill">
                <span aria-hidden="true">🔒</span>
                <span>
                  <strong>אפס שמירת מיילים:</strong> המערכת מבקשת{' '}
                  <code>openid</code> בלבד ומאמתת מול SHA-256 Hash חד-כיווני של
                  מזהה החשבון.
                </span>
              </div>
              {authError && (
                <div className="field-error-note" role="alert">
                  {authError}
                </div>
              )}
              <button
                type="button"
                className="wizard-primary-btn admin-google-btn"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
              >
                {signingIn ? 'מתחבר ל-Google...' : '🔐 התחברות עם Google'}
              </button>
            </div>
          ) : !me.is_admin ? (
            <div className="admin-auth-gate">
              <div className="admin-auth-icon" aria-hidden="true">
                🔑
              </div>
              <h3 className="admin-auth-heading">
                נדרשת הוספת החשבון לרשימת המורשים
              </h3>
              <p className="admin-auth-desc">
                התחברת בהצלחה, אך החשבון עדיין אינו מופיע ברשימת מנהלי המערכת.
                כדי לאשר אותו <strong>ללא שמירת המייל שלך בשום מקום</strong>,
                העתק את ה-Hash החד-כיווני והוסף אותו ל-
                <code>ADMIN_GOOGLE_SUB_HASHES</code>:
              </p>
              <div className="admin-hash-box">
                <code>{me.sub_hash}</code>
                <button
                  type="button"
                  className="wizard-secondary-btn admin-copy-btn"
                  onClick={handleCopyHash}
                >
                  {copiedHash ? '✓ הועתק' : 'העתק Hash'}
                </button>
              </div>
            </div>
          ) : (
            <div className="admin-content">
              {overview && (
                <div className="admin-kpi-grid">
                  <div className="admin-kpi-card">
                    <span className="admin-kpi-val">
                      {overview.active_daycares_count.toLocaleString()}
                    </span>
                    <span className="admin-kpi-lbl">מסגרות פעילות</span>
                  </div>
                  <button
                    type="button"
                    className="admin-kpi-card clickable"
                    onClick={() => setActiveTab('reports')}
                  >
                    <span className="admin-kpi-val">
                      {overview.active_parent_reports_count.toLocaleString()}
                    </span>
                    <span className="admin-kpi-lbl">דיווחי מחיר פעילים</span>
                  </button>
                  <button
                    type="button"
                    className={`admin-kpi-card clickable ${
                      overview.open_feedback_count > 0 ? 'highlight' : ''
                    }`}
                    onClick={() => setActiveTab('feedback')}
                  >
                    <span className="admin-kpi-val">
                      {overview.open_feedback_count.toLocaleString()}
                    </span>
                    <span className="admin-kpi-lbl">משובים חדשים</span>
                  </button>
                  <button
                    type="button"
                    className={`admin-kpi-card clickable ${
                      overview.open_corrections_count > 0 ? 'highlight' : ''
                    }`}
                    onClick={() => setActiveTab('corrections')}
                  >
                    <span className="admin-kpi-val">
                      {overview.open_corrections_count.toLocaleString()}
                    </span>
                    <span className="admin-kpi-lbl">פניות טעות פתוחות</span>
                  </button>
                  <div className="admin-kpi-card">
                    <span className="admin-kpi-val admin-kpi-date">
                      {overview.latest_etl_checked_at
                        ? overview.latest_etl_checked_at.slice(0, 10)
                        : '—'}
                    </span>
                    <span className="admin-kpi-lbl">עדכון ETL אחרון</span>
                  </div>
                </div>
              )}

              {overview?.benchmark_status && (
                <div
                  className={`admin-benchmark-banner ${
                    overview.benchmark_status.needs_attention ? 'warning' : 'ok'
                  }`}
                  role={overview.benchmark_status.needs_attention ? 'alert' : 'status'}
                >
                  <div className="admin-benchmark-banner-text">
                    <strong>
                      {overview.benchmark_status.needs_attention
                        ? '⚠️ נדרש אימות/עדכון תעריפי מעון סמל (G-06): '
                        : '✅ תעריפי מעון סמל מפוקחים (G-06): '}
                    </strong>
                    <span>{overview.benchmark_status.message_he}</span>{' '}
                    <a
                      href={overview.benchmark_status.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="admin-benchmark-link"
                    >
                      דף הצו ב-gov.il ↗
                    </a>
                  </div>
                  <button
                    type="button"
                    className="admin-benchmark-check-btn"
                    disabled={verifyingBenchmarks}
                    onClick={async () => {
                      setVerifyingBenchmarks(true);
                      try {
                        const report = await verifyAdminBenchmarks();
                        if (report) {
                          setOverview((prev) =>
                            prev ? { ...prev, benchmark_status: report } : prev
                          );
                        }
                      } finally {
                        setVerifyingBenchmarks(false);
                      }
                    }}
                  >
                    {verifyingBenchmarks ? 'בודק...' : '🔄 בדוק עכשיו מול gov.il'}
                  </button>
                </div>
              )}

              <div className="admin-tabs-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'feedback'}
                  className={`admin-tab-btn ${activeTab === 'feedback' ? 'active' : ''}`}
                  onClick={() => setActiveTab('feedback')}
                >
                  💬 משובים והצעות
                  <span className="admin-tab-count">{feedbackItems.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'corrections'}
                  className={`admin-tab-btn ${activeTab === 'corrections' ? 'active' : ''}`}
                  onClick={() => setActiveTab('corrections')}
                >
                  🚩 מצאתם טעות?
                  <span className="admin-tab-count">
                    {correctionItems.length}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'reports'}
                  className={`admin-tab-btn ${activeTab === 'reports' ? 'active' : ''}`}
                  onClick={() => setActiveTab('reports')}
                >
                  💰 דיווחי מחירים
                  <span className="admin-tab-count">
                    {recentReports.length}
                  </span>
                </button>
              </div>

              {/* לשונית 1: משובים והצעות */}
              {activeTab === 'feedback' && (
                <div className="admin-tab-panel">
                  <div className="admin-toolbar">
                    <input
                      type="search"
                      className="admin-search-input"
                      aria-label="חיפוש חופשי במשובים"
                      placeholder="🔍 חיפוש חופשי במשובים..."
                      value={fbSearch}
                      onChange={(e) => setFbSearch(e.target.value)}
                    />
                    <select
                      aria-label="סינון משובים לפי קטגוריה"
                      value={fbCatFilter}
                      onChange={(e) =>
                        setFbCatFilter(
                          e.target.value as SiteFeedbackCategory | ''
                        )
                      }
                    >
                      <option value="">כל הקטגוריות</option>
                      <option value="site_bug">🐞 תקלה באתר</option>
                      <option value="improvement_suggestion">
                        💡 הצעה לשיפור
                      </option>
                      <option value="question_or_feature">
                        ✨ שאלה / פיצ׳ר
                      </option>
                      <option value="general_other">💬 משוב כללי</option>
                    </select>
                    <select
                      aria-label="סינון משובים לפי סטטוס"
                      value={fbStatusFilter}
                      onChange={(e) =>
                        setFbStatusFilter(
                          e.target.value as SiteFeedbackStatus | ''
                        )
                      }
                    >
                      <option value="">כל הסטטוסים</option>
                      <option value="new">חדש</option>
                      <option value="resolved">הושלם</option>
                      <option value="archived">ארכיון</option>
                    </select>
                    <select
                      aria-label="סינון משובים לפי מכשיר"
                      value={fbViewportFilter}
                      onChange={(e) => setFbViewportFilter(e.target.value)}
                    >
                      <option value="">כל המכשירים</option>
                      <option value="mobile">📱 מובייל</option>
                      <option value="tablet">📋 טאבלט</option>
                      <option value="desktop">💻 מחשב</option>
                    </select>
                    <select
                      aria-label="מיון משובים"
                      value={fbSort}
                      onChange={(e) =>
                        setFbSort(
                          e.target.value as
                            | 'newest'
                            | 'oldest'
                            | 'status'
                            | 'category'
                        )
                      }
                    >
                      <option value="newest">מיון: חדש לישן</option>
                      <option value="oldest">מיון: ישן לחדש</option>
                      <option value="status">מיון: לפי סטטוס</option>
                      <option value="category">מיון: לפי קטגוריה</option>
                    </select>
                    <button
                      type="button"
                      className="admin-export-btn"
                      onClick={handleExportFeedbackCsv}
                      disabled={visibleFeedback.length === 0}
                    >
                      📥 ייצוא CSV
                    </button>
                  </div>

                  {loadingData ? (
                    <div className="admin-center-state">
                      <span
                        className="list-loading-spinner"
                        aria-hidden="true"
                      />
                      <span>טוען משובים...</span>
                    </div>
                  ) : visibleFeedback.length === 0 ? (
                    <div className="admin-empty-state">
                      אין משובים תואמים לסינון הנוכחי.
                    </div>
                  ) : (
                    <div className="admin-items-list">
                      {visibleFeedback.map((fb) => {
                        const isEditing = editingFbId === fb.feedback_id;
                        const isConfirmingDelete =
                          confirmDeleteFbId === fb.feedback_id;
                        return (
                          <div
                            key={fb.feedback_id}
                            className={`admin-item-card status-${fb.status}`}
                          >
                            <div className="admin-item-top">
                              <div className="admin-item-badges">
                                <span
                                  className={`admin-status-pill pill-${fb.status}`}
                                >
                                  {FEEDBACK_STATUS_LABELS[fb.status]}
                                </span>
                                <span className="admin-cat-badge">
                                  {FEEDBACK_CATEGORY_LABELS[fb.category]}
                                </span>
                                <span className="admin-meta-muted">
                                  {fb.created_at.slice(0, 16).replace('T', ' ')}{' '}
                                  ·{' '}
                                  {VIEWPORT_LABELS[fb.viewport_kind] ||
                                    fb.viewport_kind}
                                </span>
                              </div>
                              <div className="admin-item-actions">
                                {fb.status !== 'resolved' ? (
                                  <button
                                    type="button"
                                    className="admin-action-btn success"
                                    onClick={() =>
                                      void handleFeedbackStatusChange(
                                        fb.feedback_id,
                                        'resolved'
                                      )
                                    }
                                  >
                                    ✓ סמן כהושלם
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="admin-action-btn"
                                    onClick={() =>
                                      void handleFeedbackStatusChange(
                                        fb.feedback_id,
                                        'new'
                                      )
                                    }
                                  >
                                    ↺ פתח מחדש
                                  </button>
                                )}
                                {fb.status !== 'archived' && (
                                  <button
                                    type="button"
                                    className="admin-action-btn"
                                    onClick={() =>
                                      void handleFeedbackStatusChange(
                                        fb.feedback_id,
                                        'archived'
                                      )
                                    }
                                  >
                                    📦 ארכיון
                                  </button>
                                )}
                                {!isEditing && (
                                  <button
                                    type="button"
                                    className="admin-action-btn"
                                    onClick={() => startEditFeedback(fb)}
                                  >
                                    ✏️ עריכה
                                  </button>
                                )}
                                {!isConfirmingDelete ? (
                                  <button
                                    type="button"
                                    className="admin-action-btn danger"
                                    onClick={() =>
                                      setConfirmDeleteFbId(fb.feedback_id)
                                    }
                                  >
                                    🗑️ מחיקה
                                  </button>
                                ) : (
                                  <span className="admin-confirm-delete">
                                    <span>למחוק?</span>
                                    <button
                                      type="button"
                                      className="admin-action-btn danger solid"
                                      onClick={() =>
                                        void handleDeleteFeedback(fb.feedback_id)
                                      }
                                    >
                                      כן, מחק
                                    </button>
                                    <button
                                      type="button"
                                      className="admin-action-btn"
                                      onClick={() => setConfirmDeleteFbId(null)}
                                    >
                                      ביטול
                                    </button>
                                  </span>
                                )}
                              </div>
                            </div>

                            {isEditing ? (
                              <div className="admin-inline-editor">
                                <select
                                  aria-label="עריכת קטגוריית משוב"
                                  value={editFbCategory}
                                  onChange={(e) =>
                                    setEditFbCategory(
                                      e.target.value as SiteFeedbackCategory
                                    )
                                  }
                                >
                                  <option value="site_bug">🐞 תקלה באתר</option>
                                  <option value="improvement_suggestion">
                                    💡 הצעה לשיפור
                                  </option>
                                  <option value="question_or_feature">
                                    ✨ שאלה / פיצ׳ר
                                  </option>
                                  <option value="general_other">
                                    💬 משוב כללי
                                  </option>
                                </select>
                                <textarea
                                  className="wizard-textarea"
                                  rows={3}
                                  maxLength={2000}
                                  value={editFbText}
                                  onChange={(e) => {
                                    setEditFbText(e.target.value);
                                    if (editFbError) setEditFbError(null);
                                  }}
                                />
                                {editFbError && (
                                  <div className="field-error-note">
                                    {editFbError}
                                  </div>
                                )}
                                <div className="admin-editor-footer">
                                  <button
                                    type="button"
                                    className="wizard-secondary-btn"
                                    onClick={() => setEditingFbId(null)}
                                  >
                                    ביטול
                                  </button>
                                  <button
                                    type="button"
                                    className="wizard-primary-btn"
                                    disabled={savingEditFb}
                                    onClick={() =>
                                      void saveEditFeedback(fb.feedback_id)
                                    }
                                  >
                                    {savingEditFb ? 'שומר...' : 'שמירת שינויים'}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <p className="admin-item-text">
                                {fb.message_text}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* לשונית 2: מצאתם טעות? */}
              {activeTab === 'corrections' && (
                <div className="admin-tab-panel">
                  <div className="admin-toolbar">
                    <input
                      type="search"
                      className="admin-search-input"
                      aria-label="חיפוש בפניות טעות"
                      placeholder="🔍 חיפוש לפי גן, יישוב או פירוט..."
                      value={corrSearch}
                      onChange={(e) => setCorrSearch(e.target.value)}
                    />
                    <select
                      aria-label="סינון פניות טעות לפי סטטוס"
                      value={corrStatusFilter}
                      onChange={(e) =>
                        setCorrStatusFilter(
                          e.target.value as
                            | 'pending'
                            | 'resolved'
                            | 'rejected'
                            | ''
                        )
                      }
                    >
                      <option value="">כל הסטטוסים</option>
                      <option value="pending">פתוח</option>
                      <option value="resolved">טופל</option>
                      <option value="rejected">נדחה</option>
                    </select>
                    <select
                      aria-label="סינון פניות טעות לפי קטגוריה"
                      value={corrCatFilter}
                      onChange={(e) => setCorrCatFilter(e.target.value)}
                    >
                      <option value="">כל סוגי הטעויות</option>
                      {Object.entries(CORRECTION_CATEGORY_LABELS).map(
                        ([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        )
                      )}
                    </select>
                    <select
                      aria-label="מיון פניות טעות"
                      value={corrSort}
                      onChange={(e) =>
                        setCorrSort(
                          e.target.value as
                            | 'newest'
                            | 'oldest'
                            | 'status'
                            | 'name'
                        )
                      }
                    >
                      <option value="newest">מיון: חדש לישן</option>
                      <option value="oldest">מיון: ישן לחדש</option>
                      <option value="status">מיון: לפי סטטוס</option>
                      <option value="name">מיון: לפי שם גן</option>
                    </select>
                    <button
                      type="button"
                      className="admin-export-btn"
                      onClick={handleExportCorrectionsCsv}
                      disabled={visibleCorrections.length === 0}
                    >
                      📥 ייצוא CSV
                    </button>
                  </div>

                  {loadingData ? (
                    <div className="admin-center-state">
                      <span
                        className="list-loading-spinner"
                        aria-hidden="true"
                      />
                      <span>טוען פניות...</span>
                    </div>
                  ) : visibleCorrections.length === 0 ? (
                    <div className="admin-empty-state">
                      אין פניות &quot;מצאתם טעות?&quot; תואמות לסינון הנוכחי.
                    </div>
                  ) : (
                    <div className="admin-items-list">
                      {visibleCorrections.map((corr) => {
                        const isConfirmingDelete =
                          confirmDeleteCorrId === corr.request_id;
                        return (
                          <div
                            key={corr.request_id}
                            className={`admin-item-card status-${corr.status}`}
                          >
                            <div className="admin-item-top">
                              <div className="admin-item-badges">
                                <span
                                  className={`admin-status-pill pill-${corr.status}`}
                                >
                                  {CORRECTION_STATUS_LABELS[corr.status] ||
                                    corr.status}
                                </span>
                                <strong className="admin-daycare-title">
                                  {corr.daycare_name || corr.daycare_id}
                                  {corr.city_name_he
                                    ? ` · ${corr.city_name_he}`
                                    : ''}
                                </strong>
                                <span className="admin-cat-badge">
                                  {CORRECTION_CATEGORY_LABELS[
                                    corr.issue_category
                                  ] || corr.issue_category}
                                </span>
                                <span className="admin-meta-muted">
                                  {corr.reported_month}
                                </span>
                              </div>
                              <div className="admin-item-actions">
                                {corr.status !== 'resolved' && (
                                  <button
                                    type="button"
                                    className="admin-action-btn success"
                                    onClick={() =>
                                      void handleCorrectionStatusChange(
                                        corr.request_id,
                                        'resolved'
                                      )
                                    }
                                  >
                                    ✓ טופל
                                  </button>
                                )}
                                {corr.status !== 'rejected' && (
                                  <button
                                    type="button"
                                    className="admin-action-btn"
                                    onClick={() =>
                                      void handleCorrectionStatusChange(
                                        corr.request_id,
                                        'rejected'
                                      )
                                    }
                                  >
                                    ✕ דחה
                                  </button>
                                )}
                                {corr.status !== 'pending' && (
                                  <button
                                    type="button"
                                    className="admin-action-btn"
                                    onClick={() =>
                                      void handleCorrectionStatusChange(
                                        corr.request_id,
                                        'pending'
                                      )
                                    }
                                  >
                                    ↺ פתח מחדש
                                  </button>
                                )}
                                {!isConfirmingDelete ? (
                                  <button
                                    type="button"
                                    className="admin-action-btn danger"
                                    onClick={() =>
                                      setConfirmDeleteCorrId(corr.request_id)
                                    }
                                  >
                                    🗑️ מחיקה
                                  </button>
                                ) : (
                                  <span className="admin-confirm-delete">
                                    <span>למחוק?</span>
                                    <button
                                      type="button"
                                      className="admin-action-btn danger solid"
                                      onClick={() =>
                                        void handleDeleteCorrection(
                                          corr.request_id
                                        )
                                      }
                                    >
                                      כן, מחק
                                    </button>
                                    <button
                                      type="button"
                                      className="admin-action-btn"
                                      onClick={() =>
                                        setConfirmDeleteCorrId(null)
                                      }
                                    >
                                      ביטול
                                    </button>
                                  </span>
                                )}
                              </div>
                            </div>
                            {typeof corr.structured_details?.details_text ===
                              'string' &&
                              corr.structured_details.details_text && (
                                <p className="admin-item-text">
                                  {corr.structured_details.details_text}
                                </p>
                              )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* לשונית 3: דיווחי מחירים */}
              {activeTab === 'reports' && (
                <div className="admin-tab-panel">
                  <div className="admin-toolbar">
                    <input
                      type="search"
                      className="admin-search-input"
                      aria-label="חיפוש בדיווחי מחירים"
                      placeholder="🔍 חיפוש לפי גן או יישוב..."
                      value={repSearch}
                      onChange={(e) => setRepSearch(e.target.value)}
                    />
                    <select
                      aria-label="סינון דיווחי מחירים לפי נראות"
                      value={repVisFilter}
                      onChange={(e) =>
                        setRepVisFilter(
                          e.target.value as 'all' | 'active' | 'hidden'
                        )
                      }
                    >
                      <option value="all">כל הדיווחים</option>
                      <option value="active">פעילים בלבד</option>
                      <option value="hidden">מוסתרים (ספאם)</option>
                    </select>
                    <select
                      aria-label="מיון דיווחי מחירים"
                      value={repSort}
                      onChange={(e) =>
                        setRepSort(
                          e.target.value as
                            | 'newest'
                            | 'price_desc'
                            | 'price_asc'
                            | 'name'
                        )
                      }
                    >
                      <option value="newest">מיון: חדש לישן</option>
                      <option value="price_desc">מיון: מחיר גבוה לנמוך</option>
                      <option value="price_asc">מיון: מחיר נמוך לגבוה</option>
                      <option value="name">מיון: לפי שם גן</option>
                    </select>
                  </div>

                  {loadingData ? (
                    <div className="admin-center-state">
                      <span
                        className="list-loading-spinner"
                        aria-hidden="true"
                      />
                      <span>טוען דיווחים...</span>
                    </div>
                  ) : visibleReports.length === 0 ? (
                    <div className="admin-empty-state">
                      טרם נרשמו דיווחי מחירים תואמים לסינון.
                    </div>
                  ) : (
                    <div className="admin-items-list">
                      {visibleReports.map((rep) => (
                        <div
                          key={rep.submission_id}
                          className={`admin-item-card ${
                            rep.is_flagged_hidden ? 'status-archived' : ''
                          }`}
                        >
                          <div className="admin-item-top">
                            <div className="admin-item-badges">
                              <span
                                className={`admin-status-pill ${
                                  rep.is_flagged_hidden
                                    ? 'pill-archived'
                                    : 'pill-resolved'
                                }`}
                              >
                                {rep.is_flagged_hidden ? 'מוסתר' : 'פעיל'}
                              </span>
                              <strong className="admin-daycare-title">
                                {rep.daycare_name}
                                {rep.city_name_he
                                  ? ` · ${rep.city_name_he}`
                                  : ''}
                              </strong>
                              <span className="admin-price-badge">
                                ₪{rep.monthly_list_price_nis.toLocaleString()}
                              </span>
                              <span className="admin-cat-badge">
                                גיל {rep.age_group}
                              </span>
                              <span className="admin-meta-muted">
                                {rep.reported_month} · שנת {rep.school_year}
                              </span>
                            </div>
                            <div className="admin-item-actions">
                              <button
                                type="button"
                                className={`admin-action-btn ${
                                  rep.is_flagged_hidden ? 'success' : 'danger'
                                }`}
                                onClick={() =>
                                  void handleToggleReportHidden(
                                    rep.submission_id,
                                    rep.is_flagged_hidden
                                  )
                                }
                              >
                                {rep.is_flagged_hidden
                                  ? '👁️ שחזר דיווח'
                                  : '🙈 הסתר (ספאם)'}
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
