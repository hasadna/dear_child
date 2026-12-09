import React, { useState } from 'react';
import {
  SiteFeedbackCategory,
  submitSiteFeedback,
} from '../../services/api-client';
import { useModalDismiss } from './useModalDismiss';

interface FeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

const FEEDBACK_CATEGORIES: {
  id: SiteFeedbackCategory;
  icon: string;
  label: string;
}[] = [
  { id: 'site_bug', icon: '🐞', label: 'תקלה באתר' },
  { id: 'improvement_suggestion', icon: '💡', label: 'הצעה לשיפור' },
  { id: 'question_or_feature', icon: '✨', label: 'שאלה או בקשה לפיצ׳ר' },
  { id: 'general_other', icon: '💬', label: 'משוב כללי / אחר' },
];

export const FeedbackModal: React.FC<FeedbackModalProps> = ({
  open,
  onClose,
}) => {
  const [category, setCategory] = useState<SiteFeedbackCategory | ''>('');
  const [messageText, setMessageText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    category?: string;
    messageText?: string;
    submit?: string;
  }>({});
  const [confirmationMsg, setConfirmationMsg] = useState<string | null>(null);

  const handleClose = () => {
    setCategory('');
    setMessageText('');
    setFieldErrors({});
    setConfirmationMsg(null);
    onClose();
  };

  useModalDismiss(open, handleClose);

  if (!open) return null;

  const trimmedLength = messageText.trim().length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: { category?: string; messageText?: string } = {};

    if (!category) {
      errors.category = 'יש לבחור קטגוריה למשוב לפני השליחה.';
    }
    if (trimmedLength < 5) {
      errors.messageText = 'נא להזין משוב מילולי של לפחות 5 תווים.';
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !category) {
      return;
    }

    setSubmitting(true);
    const res = await submitSiteFeedback({
      category,
      message_text: messageText.trim(),
      turnstile_token: 'turnstile-pass-feedback',
    });
    setSubmitting(false);

    if (res.status === 'accepted') {
      setConfirmationMsg(res.message_he);
    } else {
      setFieldErrors({ submit: res.message_he });
    }
  };

  return (
    <div
      className="app-dialog-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feedback-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div className="wizard-modal-card feedback-modal-card menu-modal-card">
        <div className="menu-modal-header">
          <h2
            id="feedback-modal-title"
            className="wizard-title"
            style={{ margin: 0 }}
          >
            💬 משוב והצעות לשיפור האתר
          </h2>
          <button
            type="button"
            className="modal-close-x-top"
            aria-label="סגירת חלון משוב"
            onClick={handleClose}
          >
            ✕
          </button>
        </div>

        <div className="menu-modal-body">
          {confirmationMsg ? (
            <div className="wizard-confirmation-screen">
              <div className="confirmation-check-circle">✓</div>
              <h3>המשוב נקלט בהצלחה</h3>
              <p className="confirmation-body-text">{confirmationMsg}</p>
            </div>
          ) : (
            <form
              onSubmit={handleSubmit}
              className="wizard-step-container"
              noValidate
            >
              <p className="wizard-subtitle" style={{ marginTop: 0 }}>
                עזרו לנו לשפר את &quot;ילדי היקר&quot; עבור הורים בכל הארץ.
              </p>

            <div className="feedback-privacy-pill">
              <span aria-hidden="true">🔒</span>
              <span>
                המשוב <strong>אנונימי לחלוטין</strong> — לא נאספים מייל, טלפון
                או פרטים מזהים. אנא אל תזינו פרטים אישיים בטקסט.
              </span>
            </div>

            <div className="required-legend-note">
              <span className="required-star">*</span> שדה חובה
            </div>

            <div className="form-field-group">
              <label className="field-label">
                בחרו קטגוריה <span className="required-star">*</span>
              </label>
              <div
                className={`feedback-category-grid ${
                  fieldErrors.category ? 'field-invalid-group' : ''
                }`}
                role="radiogroup"
                aria-label="קטגוריית המשוב"
              >
                {FEEDBACK_CATEGORIES.map((item) => {
                  const selected = category === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`feedback-cat-card ${selected ? 'selected' : ''}`}
                      onClick={() => {
                        setCategory(item.id);
                        setFieldErrors((prev) => ({
                          ...prev,
                          category: undefined,
                        }));
                      }}
                    >
                      <span className="feedback-cat-top">
                        <span className="feedback-cat-icon" aria-hidden="true">
                          {item.icon}
                        </span>
                        <strong className="feedback-cat-title">
                          {item.label}
                        </strong>
                        {selected && (
                          <span className="feedback-cat-check" aria-hidden="true">
                            ✓
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              {fieldErrors.category && (
                <div className="field-error-note">{fieldErrors.category}</div>
              )}
            </div>

            <div className="form-field-group">
              <div className="feedback-label-row">
                <label className="field-label" htmlFor="feedback-message-input">
                  פירוט המשוב או ההצעה <span className="required-star">*</span>
                </label>
                <span className="feedback-char-counter">
                  {trimmedLength.toLocaleString()} / 2,000
                </span>
              </div>
              <textarea
                id="feedback-message-input"
                className={`wizard-textarea ${
                  fieldErrors.messageText ? 'field-invalid-group' : ''
                }`}
                rows={4}
                maxLength={2000}
                value={messageText}
                onChange={(e) => {
                  setMessageText(e.target.value);
                  if (fieldErrors.messageText) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      messageText: undefined,
                    }));
                  }
                }}
                placeholder="ספרו לנו מה עבד טוב, מה נתקע או מה כדאי להוסיף..."
              />
              {fieldErrors.messageText && (
                <div className="field-error-note">
                  {fieldErrors.messageText}
                </div>
              )}
            </div>

            {fieldErrors.submit && (
              <div className="field-error-note" role="alert">
                {fieldErrors.submit}
              </div>
            )}

            <div className="wizard-footer-nav" style={{ justifyContent: 'flex-end' }}>
              <button
                type="submit"
                className="wizard-primary-btn"
                disabled={submitting}
              >
                {submitting ? 'שולח משוב...' : 'שליחת משוב'}
              </button>
            </div>
          </form>
          )}
        </div>
      </div>
    </div>
  );
};
