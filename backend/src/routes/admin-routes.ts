import crypto from 'node:crypto';
import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppConfig } from '../config/env.js';
import {
  CorrectionRequestRecord,
  DaycareRepository,
  SiteFeedbackCategory,
  SiteFeedbackStatus,
} from '../db/daycare-repository.js';
import { verifyOfficialBenchmarksLive } from '../etl/benchmark-verifier.js';
import {
  AUTH_COOKIE_NAME,
  decryptAuthSessionCookie,
} from '../security/nullifiers.js';
import { MapPinsResponseCache } from './map-pins-cache.js';

const VALID_FEEDBACK_CATEGORIES = new Set<SiteFeedbackCategory>([
  'site_bug',
  'improvement_suggestion',
  'question_or_feature',
  'general_other',
]);
const VALID_FEEDBACK_STATUSES = new Set<SiteFeedbackStatus>([
  'new',
  'resolved',
  'archived',
]);
const VALID_CORRECTION_STATUSES = new Set<CorrectionRequestRecord['status']>([
  'pending',
  'resolved',
  'rejected',
]);

/**
 * מחשב SHA-256 חד-כיווני על מזהה Google האטום (sub) — אפס שמירה או בקשה של מייל/PII.
 */
export function hashAdminGoogleSub(sub: string): string {
  return crypto.createHash('sha256').update(sub).digest('hex');
}

function isAuthorizedAdminSub(subHash: string, config: AppConfig): boolean {
  if (config.adminGoogleSubHashes.length > 0) {
    return config.adminGoogleSubHashes.includes(subHash);
  }
  // בסביבת פיתוח/לוקאלי בלבד, כאשר טרם הוגדרה רשימת Hashes, מאפשרים למשתמש המחובר לבדוק את מסך האדמין
  return config.nodeEnv !== 'production';
}

export async function registerAdminRoutes(
  app: FastifyInstance,
  repo: DaycareRepository,
  config: AppConfig,
  mapPinsCache?: MapPinsResponseCache
): Promise<void> {
  const resolveSession = (req: FastifyRequest) => {
    const cookieVal = req.cookies?.[AUTH_COOKIE_NAME];
    if (!cookieVal) return null;
    return decryptAuthSessionCookie(cookieVal, config.secretPepper);
  };

  const requireAdmin = (
    req: FastifyRequest,
    reply: FastifyReply
  ): { subHash: string } | null => {
    const session = resolveSession(req);
    if (!session) {
      reply.code(401).send({
        error_code: 'ADMIN_AUTH_REQUIRED',
        message_he: 'נדרשת התחברות עם Google לצפייה במסך הניהול.',
      });
      return null;
    }
    const subHash = hashAdminGoogleSub(session.sub);
    if (!isAuthorizedAdminSub(subHash, config)) {
      reply.code(403).send({
        error_code: 'ADMIN_FORBIDDEN',
        message_he: 'לחשבון זה אין הרשאת ניהול.',
      });
      return null;
    }
    return { subHash };
  };

  // בדיקת מצב אימות אדמין (מחזיר רק Hash חד-כיווני של sub — ללא מייל וללא PII)
  app.get('/api/v1/admin/me', async (req) => {
    const session = resolveSession(req);
    if (!session) {
      return {
        authenticated: false,
        is_admin: false,
        sub_hash: null,
        admin_configured: config.adminGoogleSubHashes.length > 0,
      };
    }
    const subHash = hashAdminGoogleSub(session.sub);
    return {
      authenticated: true,
      is_admin: isAuthorizedAdminSub(subHash, config),
      sub_hash: subHash,
      admin_configured: config.adminGoogleSubHashes.length > 0,
    };
  });

  // כרטיסי סיכום מערכת ו-ETL
  app.get('/api/v1/admin/overview', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const stats = await repo.getAdminOverviewStats();
    return { stats };
  });

  // אימות חי של תעריפי מעון סמל מול gov.il בלחיצת כפתור ממסך הניהול (G-06)
  app.post('/api/v1/admin/verify-benchmarks', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const report = await verifyOfficialBenchmarksLive();
    return { report };
  });

  // רשימת משובים אנונימיים
  app.get('/api/v1/admin/feedback', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const q = (req.query || {}) as Record<string, unknown>;
    const rawCat = typeof q.category === 'string' ? q.category : undefined;
    const rawStatus = typeof q.status === 'string' ? q.status : undefined;
    const category =
      rawCat && VALID_FEEDBACK_CATEGORIES.has(rawCat as SiteFeedbackCategory)
        ? (rawCat as SiteFeedbackCategory)
        : undefined;
    const status =
      rawStatus && VALID_FEEDBACK_STATUSES.has(rawStatus as SiteFeedbackStatus)
        ? (rawStatus as SiteFeedbackStatus)
        : undefined;

    const items = await repo.listSiteFeedback({ category, status, limit: 300 });
    return { items };
  });

  // עדכון סטטוס, קטגוריה או תוכן של משוב
  app.patch('/api/v1/admin/feedback/:feedback_id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const params = req.params as { feedback_id: string };
    const body = (req.body || {}) as Record<string, unknown>;

    const patch: {
      status?: SiteFeedbackStatus;
      category?: SiteFeedbackCategory;
      messageText?: string;
    } = {};

    if (body.status !== undefined) {
      const status = body.status as SiteFeedbackStatus;
      if (!VALID_FEEDBACK_STATUSES.has(status)) {
        reply.code(422);
        return {
          error_code: 'VALIDATION_ERROR',
          message_he: 'סטטוס משוב לא תקין.',
        };
      }
      patch.status = status;
    }
    if (body.category !== undefined) {
      const category = body.category as SiteFeedbackCategory;
      if (!VALID_FEEDBACK_CATEGORIES.has(category)) {
        reply.code(422);
        return {
          error_code: 'VALIDATION_ERROR',
          message_he: 'קטגוריית משוב לא תקינה.',
        };
      }
      patch.category = category;
    }
    if (body.message_text !== undefined) {
      const text =
        typeof body.message_text === 'string' ? body.message_text.trim() : '';
      if (text.length < 5 || text.length > 2000) {
        reply.code(422);
        return {
          error_code: 'VALIDATION_ERROR',
          message_he: 'אורך טקסט המשוב חייב להיות בין 5 ל-2,000 תווים.',
        };
      }
      patch.messageText = text;
    }

    if (Object.keys(patch).length === 0) {
      reply.code(422);
      return {
        error_code: 'VALIDATION_ERROR',
        message_he: 'לא סופקו שדות לעדכון.',
      };
    }

    const updated = await repo.updateSiteFeedback(params.feedback_id, patch);
    if (!updated) {
      reply.code(404);
      return {
        error_code: 'FEEDBACK_NOT_FOUND',
        message_he: 'המשוב המבוקש לא נמצא.',
      };
    }
    return { status: 'updated' };
  });

  // מחיקת משוב
  app.delete('/api/v1/admin/feedback/:feedback_id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const params = req.params as { feedback_id: string };
    const deleted = await repo.deleteSiteFeedback(params.feedback_id);
    if (!deleted) {
      reply.code(404);
      return {
        error_code: 'FEEDBACK_NOT_FOUND',
        message_he: 'המשוב המבוקש לא נמצא.',
      };
    }
    return { status: 'deleted' };
  });

  // רשימת דיווחי "מצאתם טעות?"
  app.get('/api/v1/admin/corrections', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const q = (req.query || {}) as Record<string, unknown>;
    const rawStatus = typeof q.status === 'string' ? q.status : undefined;
    const status =
      rawStatus &&
      VALID_CORRECTION_STATUSES.has(rawStatus as CorrectionRequestRecord['status'])
        ? (rawStatus as CorrectionRequestRecord['status'])
        : undefined;
    const items = await repo.listCorrectionRequestsWithDaycare(status);
    return { items };
  });

  // עדכון סטטוס פניית "מצאתם טעות?"
  app.patch('/api/v1/admin/corrections/:request_id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const params = req.params as { request_id: string };
    const body = (req.body || {}) as Record<string, unknown>;
    const status = body.status as CorrectionRequestRecord['status'];
    if (!VALID_CORRECTION_STATUSES.has(status)) {
      reply.code(422);
      return {
        error_code: 'VALIDATION_ERROR',
        message_he: 'סטטוס פנייה לא תקין.',
      };
    }
    const updated = await repo.resolveCorrectionRequest({
      requestId: params.request_id,
      newStatus: status,
    });
    if (!updated) {
      reply.code(404);
      return {
        error_code: 'CORRECTION_NOT_FOUND',
        message_he: 'פניית התיקון לא נמצאה.',
      };
    }
    return { status: 'updated' };
  });

  // מחיקת פניית "מצאתם טעות?"
  app.delete('/api/v1/admin/corrections/:request_id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const params = req.params as { request_id: string };
    const deleted = await repo.deleteCorrectionRequest(params.request_id);
    if (!deleted) {
      reply.code(404);
      return {
        error_code: 'CORRECTION_NOT_FOUND',
        message_he: 'פניית התיקון לא נמצאה.',
      };
    }
    return { status: 'deleted' };
  });

  // רשימת דיווחי מחירים אחרונים (אנונימיים לחלוטין) למניעת ספאם
  app.get('/api/v1/admin/reports/recent', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const items = await repo.listRecentParentReports(150);
    return { items };
  });

  // הסתרה או שחזור של דיווח מחיר ספאם/שגוי
  app.patch('/api/v1/admin/reports/:submission_id', async (req, reply) => {
    if (!requireAdmin(req, reply)) return;
    const params = req.params as { submission_id: string };
    const body = (req.body || {}) as Record<string, unknown>;
    if (typeof body.is_flagged_hidden !== 'boolean') {
      reply.code(422);
      return {
        error_code: 'VALIDATION_ERROR',
        message_he: 'יש לציין ערך בוליאני עבור is_flagged_hidden.',
      };
    }
    const updated = await repo.setParentReportHidden(
      params.submission_id,
      body.is_flagged_hidden
    );
    if (!updated) {
      reply.code(404);
      return {
        error_code: 'REPORT_NOT_FOUND',
        message_he: 'דיווח המחיר לא נמצא.',
      };
    }
    mapPinsCache?.invalidateAll();
    return { status: 'updated' };
  });
}
