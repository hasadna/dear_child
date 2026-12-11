<div dir="rtl">

# מעקב פערים, דחיות וצ'קליסט טרום-השקה (`MVP1` → `Production` → `Phase 2`)

מסמך זה מרכז במקום אחד את **כל ההקלות הזמניות, הטיוטות, האינטגרציות החסרות והפיצ'רים שנדחו בכוונה** במהלך פיתוח `MVP1`, כדי שלא נשכח אף פרט לפני העלייה לאוויר (`Production`) ובמעבר לשלב ב' (`Phase 2`).

---

## 1. חוסמים קריטיים לפני עלייה ל-`Production` (`Go-Live Blockers`)

| # | נושא | מצב נוכחי בפיתוח (`Dev / Local`) | מה נדרש לביצוע לפני השקה | קבצים רלוונטיים |
|---|---|---|---|---|
| **G-01** | **אימות Google OIDC אמיתי** | הוזרק `GOOGLE_CLIENT_ID` ל-Vault ב-`hasadna-k8s` ונקרא ב-runtime מ-`/api/v1/health`. | אימות בדיקת התחברות מלאה בפועל ב-`https://dear-child.hasadna.org.il/` (`Scope: openid` בלבד + `Authorized JavaScript origins`). | `frontend/src/utils/google-auth.ts`, `backend/src/security/external-verifiers.ts`, `.env.example` |
| **G-02** | **Cloudflare Turnstile אמיתי** | הוגדר Widget + `TURNSTILE_SECRET_KEY` ב-Terraform (`hasadna-iac/modules/apps/dear-child.tf`) וב-Vault; בצד הלקוח עדיין נדרש Site Key אמיתי. | הטמעת סקריפט ה-Widget ב-Frontend עם `SITE_KEY` של ה-Widget מ-Cloudflare במקום טוקן הדמה, ובדיקה בייצור. | `frontend/src/components/crowdsourcing/ParentReportWizardModal.tsx`, `backend/src/security/external-verifiers.ts` |
| **G-03** | **אישור משפטי סופי לתנאי השימוש, מדיניות הפרטיות והנגישות** | המודאל `TermsAndPrivacyModal.tsx` מציג כרגע **נוסח טיוטה** (עם תגית טיוטה) לפני אישור היועץ המשפטי של הסדנא. | קבלת נוסח מאושר מהיועץ המשפטי של הסדנא (כולל כתב ויתור, הודעת פרטיות לפי תיקון 13, מדיניות עוגיות, ופרטי רכז/ת נגישות לפי ת"י 5568), עדכון הטקסט והסרת תווית ה"טיוטה". | `frontend/src/components/shell/TermsAndPrivacyModal.tsx`, `docs/03_legal_and_privacy_consultation_brief.md` |
| **G-04** | **מפתחות הצפנה (`Peppers`) ו-Vault ב-`hasadna-k8s`** | ✅ הוגדר ב-`hasadna-iac` (`09.12.2026`): `SECRET_PEPPER` ו-`QUOTA_PEPPER_SEPARATE` מנוהלים ב-Terraform + Vault ב-`Projects/dear-child/app`. | וידוא הגבלת גישה ל-DB לפחות מ-10 מורשי גישה (`D-24`) ווידוא ריצת `CronJob` לאיפוס השנתי ב-31 באוגוסט. | `backend/src/config/env.ts`, `docs/07_deployment_guide_hasadna_k8s.md` |
| **G-05** | **הרצת צינור ETL חי מלא מול מאגרי הממשלה והרשויות** | ✅ הושלם ועודכן (`10.12.2026`): שאיבה חיה מלאה + `CronJobs` ב-K8s + גיבוי `Snapshot` ללא PII למרשם העיצומים הכספיים (נגד חסימת IP בענן) + העשרת ממ"ד וקיבולת משכבה `624` בת"א למסגרות רשמיות מצטלבות בלבד (`Zero-PII`). | אימות ריצת `weekly-gov-etl` הבאה בקלאסטר ופתיחת פיילוט גיליון ת"א / שכבה 925 מלאה לאחר אישור משפטי סופי. | `backend/src/etl/`, `backend/data/snapshots/` |
| **G-06** | **עדכון שנתי ואימות תעריפי מעון סמל וצהרוני ניצנים (Benchmarks)** | ✅ הושלם (`11.12.2026`): אומתו ועודכנו תעריפי תשפ"ז הרשמיים (`3,701 / 2,866 / 2,511 ₪` למעון סמל מלכ"ר דרגה 12 + טווחי ניצנים לפי אשכול), הוטמעו בכרטיס הגן המלא בלבד, ונוסף מנגנון אימות אוטומטי (`benchmark-verifier.ts`) ב-ETL השבועי + התראה וכפתור בדיקה חי במסך האדמין (`?admin=1`) + טסט אוטומטי ב-CI. | מעקב שנתי במסך האדמין לקראת שנת תשפ"ח (`2028`) ועדכון הטבלה בעת פרסום צו חדש. | `backend/src/db/seed-dictionaries.ts`, `backend/src/etl/benchmark-verifier.ts`, `frontend/src/components/daycare/DaycareProfileModal.tsx`, `frontend/src/components/admin/AdminDashboardModal.tsx` |
| **G-07** | **ביקורת נגישות בפועל (`ת"י 5568 / WCAG AA`)** | קיים מבנה סמנטי וטבלה נגישה לצד המפה, אך טרם בוצעה בדיקת קורא מסך (`NVDA`/`VoiceOver`) וניווט מקלדת מלא. | ביצוע בדיקת נגישות מלאה (ניווט מקלדת ב-Dropdowns, באשף הדיווח ובמודאלים, ניגודיות צבעים, `aria-live`) ועדכון הצהרת הנגישות. | `frontend/src/components/` |
| **G-08** | **הגדרת Secret מורשי אדמין (`ADMIN_GOOGLE_SUB_HASHES`)** | מסך הניהול (`?admin=1`) מוכן ומאמת מול SHA-256 Hash חד-כיווני של מזהה Google (`sub`) — **אפס שמירת מיילים**. | הוספת Secret `ADMIN_GOOGLE_SUB_HASHES` ל-Vault ב-`hasadna-k8s` עם ה-Hashes של המורשים (מנהל הפרויקט, איש הקשר בסדנא וגורמים מורשים נוספים — כל אחד נכנס פעם אחת ל-`?admin=1` ומעתיק את ה-Hash שלו). | `backend/src/routes/admin-routes.ts`, `backend/src/config/env.ts` |
| **G-09** | **דיוק קואורדינטות, פיזור צנטרואידים ו-Geocoding Backfill מלא** | ריצת Backfill + ניסיון חוזר הושלמו בפרודקשן (`11.12.2026`): ערימת מרכז ת״א ירדה מ-`503` ל-`71`, סך המסגרות בערימות של 30+ ירד מ-`11,817` ל-`1,338` (מתוכן `882` ללא כתובת רחוב במאגרי הממשלה ו-`456` עם כתובת), וחריגות >10 ק״מ ירדו מ-`316` ל-`188`. נוספה הגנת `resetExtremeOutliers` (>20 ק״מ עם אימות רוב יישובי) שמאפסת אוטומטית גם קואורדינטות שגויות מהמאגרים הממשלתיים (למשל גנים מהגליל באילת) + תגית `"מיקום משוער"` בכרטיס הגן. | **טיפול ב-~450 הכתובות הנותרות שחסרות ב-OSM** (בעיקר ביתר עילית `54`, מעלה אדומים `44`, ות״א `70`): לבדוק מול איש הקשר בסדנא אם קיימת גישה ל**שכבת נקודות כתובת של מפ"י** (אופציה ב׳: הצלבה לוקאלית חד-פעמית ← ייצוא `backend/data/geocode-overrides.json` זעיר (~30KB) לריפו שנטען אוטומטית ל-`geocode_cache` בכל ETL) או ל-**GovMap API Token / Free-Tier Fallback** (אופציה א׳: `GEOCODE_FALLBACK_API_KEY` שרץ בקלאסטר רק על `found = FALSE` ונשמר לצמיתות ב-`geocode_cache`). לאחר הפריסה הקרובה להריץ `node dist/etl/run-reconcile.js` בפוד + `Restart` ל-`dear-child-app` להחלת ניקוי החריגות >20 ק״מ. | `backend/src/etl/location-reconciler.ts`, `backend/src/etl/run-geocode-backfill.ts`, `backend/src/etl/geocode-query-variants.ts`, `backend/src/etl/geocode-variants-runner.ts`, `backend/src/etl/run-sync.ts` |

---

## 2. מגבלות `MVP1` שנדחו בכוונה לשלב ב' (`Phase 2 Roadmap`)

| # | נושא | מצב נוכחי ב-`MVP1` | יעד לשלב ב' (`Phase 2`) | מיקום בקוד / תיעוד |
|---|---|---|---|---|
| **P2-01** | **דיווח על מסגרות שאינן במאגרי הממשלה והרשויות** | בשלב 1 של אשף הדיווח מוצגת ההודעה: *"ℹ️ לא מצאתם את הגן? כרגע ניתן לדווח על מסגרות המופיעות במאגרי הממשלה והרשויות המקומיות בלבד. מסלול דיווח על מסגרות שאינן במרשם ייפתח בהמשך."* | פתיחת מסלול הוספת גנים פרטיים שאינם במרשם הרשמי, תוך הסתרת מספר בית ב-`public` (רחוב ומיקום מקורב בלבד עד אימות בעלים), הצלבת כפילויות ו-`PostGIS` + `Nominatim`. | `frontend/src/components/crowdsourcing/ParentReportWizardModal.tsx`, `docs/02_decisions_log_and_roadmap.md` (`D-28`) |
| **P2-02** | **מסלול הזדהות בעלי גנים (`Owner Claim` + `SMS/Voice OTP`)** | לא קיים ב-`MVP1`. | התקשרות עם ספק `SMS + Voice OTP` ישראלי יחיד במודל Prepaid (כגון `019` / `InforU` עם נספח `תקנה 15` ואחסון בישראל בלבד — פסילת `WhatsApp Cloud API`), אימות בעלות עיוור, `Opt-In` מתועד לחשיפת כתובת/טלפון, ללא דריסת דיווחי הורים. | `docs/02_decisions_log_and_roadmap.md` (`D-27`, `D-28`) |
| **P2-03** | **ממשק בקרה (`Moderation UI`) לפניות `"מצאתם טעות?"` ומשוב** | ✅ הושלם (`10.12.2026`): מסך ניהול מוגן (`?admin=1`) עם אימות Google Zero-Email (`SHA-256 sub hash`), צפייה במשובים, פניות טעות ודיווחי מחירים אחרונים + ייצוא CSV. | הזרקת `ADMIN_GOOGLE_SUB_HASHES` ב-Vault של הסדנא (ראה `G-08`). | `frontend/src/components/admin/AdminDashboardModal.tsx`, `backend/src/routes/admin-routes.ts` |
| **P2-04** | **פיצ'רי המשך (`Backlog` עתידי)** | ✅ הושלמו ב-`10.12.2026` (`D-39`): השוואת 2–4 גנים זה לצד זה (`DaycareCompareModal`), מועדפים מקומיים ושיתוף רשימה (`?saved=`), מיון חכם ומרחק/GPS, היסטוגרמת מחירים ו-`PWA` (לצד ייצוא `XLSX` קיים). | בחינה עתידית של התראות שינוי מחיר ומדדי איכות מובנים סגורים בכפוף לייעוץ משפטי (`D-33`). | `frontend/src/components/daycare/DaycareCompareModal.tsx`, `frontend/src/utils/discovery-helpers.ts` |

---

## 3. נוהל עבודה מחייב עם מסמך זה
- **כל פשרה זמנית, Mock, טיוטה או מגבלת `MVP1` חדשה** שמוכנסת לקוד חייבת להירשם בטבלה המתאימה במסמך זה.
- **כל פער שנסגר** מסומן כ-`✅ הושלם` עם תאריך וקישור לקומיט/PR.

</div>
