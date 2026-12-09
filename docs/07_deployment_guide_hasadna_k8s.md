<div dir="rtl">

# מדריך פריסה ותפעול של ״ילדי היקר״

**קלאסטר הסדנא** מנוהל מהמאגר [`hasadna-k8s/apps/dear-child`](https://github.com/hasadna/hasadna-k8s/tree/master/apps/dear-child). שם מופיעים נתיב ה-`Vault`, הגדרות ה-`Ingress`, סדר המיגרציות והוראות העלייה לאוויר. כל עדכון ל-`main` שעובר בדיקות ובניית תמונה מעדכן את תג התמונה המלא באותו מאגר באמצעות פעולת הפריסה של הסדנא.

- **האפליקציה החיה:** `https://dear-child.hasadna.org.il/`
- **לוח בקרה `ArgoCD` (כניסה עם GitHub):** `https://argocd.hasadna.org.il/`
- **הגדרות Terraform / Vault / Cloudflare Turnstile / DNS (לפתיחת PR):** [`hasadna/hasadna-iac/modules/apps/dear-child.tf`](https://github.com/hasadna/hasadna-iac/blob/main/modules/apps/dear-child.tf)

**פריסה עצמאית** בקלאסטר נפרד באמצעות המניפסטים שב-`docs/k8s/` מתוארת בהמשך. הנתיב ב-`Vault`, תוסף ה-`Argo CD` והפקודות במדריך זה שייכים לסביבת הפריסה העצמאית.

---

## 1. טופולוגיית הקונטיינרים והארכיטקטורה (`D-26`, `D-38`)

בהתאם להחלטה `D-38`, האפליקציה כולה ארוזה ב**תמונת Docker רב-שלבית יחידה** (`ghcr.io/hasadna/dear_child:latest`), הנבנית אוטומטית ב-GitHub Actions ([`.github/workflows/ci-cd.yml`](../.github/workflows/ci-cd.yml)) בכל דחיפה ל-`main`:

<div dir="ltr">

```mermaid
flowchart LR
    Ingress["NGINX Ingress (TLS)\nyaldihayakar.hasadna.org.il"] --> Svc["Service: dear-child-service\n(ClusterIP :80 -> :3000)"]
    Svc --> Pod1["Pod 1: dear-child-app\n(Fastify: Static SPA + /api/v1/* + /mcp)"]
    Svc --> Pod2["Pod 2: dear-child-app\n(Fastify: Static SPA + /api/v1/* + /mcp)"]
    Pod1 --> PG[("PostgreSQL 17 + PostGIS 3.4\n(public + app_private)")]
    Pod2 --> PG
    CronDaily["CronJob (Daily 00:45 UTC)\ndist/etl/run-sync.js (daily)"] --> PG
    CronWeekly["CronJob (Weekly Sun 01:30 UTC)\ndist/etl/run-sync.js (weekly)"] --> PG
    CronMonthly["CronJob (Monthly 1st 02:00 UTC)\ndist/etl/run-sync.js (monthly)"] --> PG
    CronPrivacy["CronJob (Annual Aug 31 03:00)\nD-34 Nullifier Reset"] --> PG
```

</div>

### מאפייני התמונה המאוחדת ([`Dockerfile`](../Dockerfile)):
- **משתמש הרצה:** `node` (`UID/GID 1000`, `runAsNonRoot: true`).
- **פורט האזנה:** `3000` (מגיש את ה-Frontend הסטטי מ-`/app/frontend/dist`, את ה-REST API תחת `/api/v1/*`, את שרת ה-MCP תחת `/mcp`, ואת בדיקת החיים ב-`/api/v1/health`).
- **תמיכה ב-Multi-Pod (`replicas: 2`):** מפתח הצפנת העוגיות (`yh_auth_session`) נגזר באופן דטרמיניסטי מתוך `SECRET_PEPPER` באמצעות `HKDF-SHA256`, כך שלא נדרש `Sticky Sessions` ב-Ingress.

---

## 2. ארבע הפעולות הנדרשות מאיש ה-DevOps להקמה (Checklist)

### שלב א': הקמת מסד נתונים `PostgreSQL 17 + PostGIS 3.4`
יש להקצות מסד נתונים בשם `dear_child` (קונטיינר `postgis/postgis:17-3.4-alpine` או שירות מנוהל התומך ב-`postgis` ו-`pg_trgm`) ולהגדיר בו את 3 משתמשי הגישה (`Roles`) המופרדים לפי [`docs/04_data_schema_v1.md`](./04_data_schema_v1.md):
1. `app_public_ro` — קריאה בלבד מ-`public` (עבור ה-REST API הציבורי ושרת ה-MCP).
2. `app_backend_write` — קריאה מ-`public` והרצת פונקציות כתיבה עיוורת (`Blind Upsert` / `Blind Withdraw`) ב-`app_private`.
3. `app_etl` — בעל ההרשאות להרצת המיגרציות (`migrate.js`) וצינור ה-ETL השבועי (`run-sync.js`).

> **סקריפט SQL חד-פעמי להקמת המסד, ההרחבות ומשתמשי הגישה (להרצה כ-Postgres Admin):**

<div dir="ltr">

```sql
CREATE DATABASE dear_child;
\c dear_child

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE ROLE app_public_ro     LOGIN PASSWORD '<STRONG_RO_PASSWORD>';
CREATE ROLE app_backend_write LOGIN PASSWORD '<STRONG_WRITE_PASSWORD>';
CREATE ROLE app_etl           LOGIN PASSWORD '<STRONG_ETL_PASSWORD>';

GRANT CREATE ON DATABASE dear_child TO app_etl;
GRANT ALL ON SCHEMA public TO app_etl;
```

</div>

> **הערה:** בסביבת Staging / בדיקה מהירה ניתן להזין את אותו `Connection String` עבור שלושת המשתנים (`DATABASE_*_URL`). בהרצה הראשונה של ה-`PreSync Job` ([`docs/k8s/jobs-migrate-and-etl.yaml`](./k8s/jobs-migrate-and-etl.yaml)), הסקריפט `node dist/db/migrate.js` מריץ את 7 מיגרציות ה-SQL ויוצר אוטומטית את הסכמות, הטבלאות, ה-Views וההרשאות לכל Role.

---

### שלב ב': הזנת הסודות ב-`HashiCorp Vault`
נתיב ה-Vault המוגדר במניפסט [`docs/k8s/secret-avp.yaml`](./k8s/secret-avp.yaml) הוא:
`secret/data/hasadna/dear-child`

> **סודות אופציונליים בשלב ראשון:** אם `GOOGLE_CLIENT_ID` או `TURNSTILE_SECRET_KEY` טרם הונפקו, ניתן להשאיר אותם ריקים (`""`) — המפה, הטבלה, החיפוש, הייצוא, ה-REST API ושרת ה-MCP יעבדו במלואם, וניתן להזין אותם בהמשך ל-Vault ללא צורך בבניית תמונת Docker מחדש.

| שם המפתח ב-Vault | תיאור והנחיית יצירה | חובה? |
|---|---|---|
| `DATABASE_PUBLIC_RO_URL` | `postgresql://app_public_ro:<PASS>@<DB_HOST>:5432/dear_child` | חובה |
| `DATABASE_BACKEND_WRITE_URL` | `postgresql://app_backend_write:<PASS>@<DB_HOST>:5432/dear_child` | חובה |
| `DATABASE_ETL_URL` | `postgresql://app_etl:<PASS>@<DB_HOST>:5432/dear_child` | חובה |
| `SECRET_PEPPER` | מפתח אקראי בן 256 ביט (`openssl rand -hex 32`) לגזירת `dedup_token` ועוגיית `HKDF`. **אסור לשמור ב-DB!** | חובה |
| `QUOTA_PEPPER_SEPARATE` | מפתח אקראי נפרד בן 256 ביט (`openssl rand -hex 32`) לטבלת מכסות הדיווחים (`auth_rate_limits`). | חובה |
| `GOOGLE_CLIENT_ID` | מזהה לקוח `OAuth 2.0 Web Client` ב-Google Cloud Console (`Scope: openid` בלבד, ללא `email`). | אופציונלי בהרצה ראשונית (חובה לדיווח הורים) |
| `TURNSTILE_SECRET_KEY` | מפתח השרת (`Secret Key`) מלוח הבקרה של `Cloudflare Turnstile`. | אופציונלי בהרצה ראשונית (חובה לדיווח הורים) |

פקודת עזר ליצירת שני מפתחות ה-Pepper ולהזנתם ל-Vault:

<div dir="ltr">

```bash
vault kv put secret/hasadna/dear-child \
  DATABASE_PUBLIC_RO_URL="postgresql://app_public_ro:..." \
  DATABASE_BACKEND_WRITE_URL="postgresql://app_backend_write:..." \
  DATABASE_ETL_URL="postgresql://app_etl:..." \
  SECRET_PEPPER="$(openssl rand -hex 32)" \
  QUOTA_PEPPER_SEPARATE="$(openssl rand -hex 32)" \
  GOOGLE_CLIENT_ID="YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com" \
  TURNSTILE_SECRET_KEY="YOUR_CLOUDFLARE_TURNSTILE_SECRET"
```

</div>

---

### שלב ג': חיבור האפליקציה ל-`ArgoCD`
כל מניפסטי ה-Kubernetes מוכנים בתיקייה [`docs/k8s/`](./k8s/) עם `kustomization.yaml`.  
כדי לרשום את האפליקציה ב-ArgoCD בקלאסטר:

<div dir="ltr">

```bash
kubectl apply -f docs/k8s/argocd-application.yaml
```

</div>

סדר הריצה האוטומטי ב-ArgoCD:
1. **`PreSync Hook Job` (`dear-child-db-migrate-and-seed`):** מריץ את 7 מיגרציות ה-SQL (`node dist/db/migrate.js`) וטוען את מילון הערים ותעריפי הסמל המפוקחים (`node dist/db/seed-dictionaries.js`).
2. **`Deployment` (`dear-child-app`):** מעלה 2 רפליקות של השרת המאוחד וממתין לבדיקת `/api/v1/health`.
3. **`Service & Ingress` (`dear-child-service`, `dear-child-ingress`):** חושף את השירות ב-HTTPS עם תעודת `letsencrypt-prod`.
4. **`CronJobs`:**
   - `dear-child-daily-facilities-etl` — סנכרון יומי (`00:45 UTC`) של מאגר המסגרות היומי והשלמת `Nominatim`.
   - `dear-child-weekly-gov-etl` — סנכרון שבועי (ראשון `01:30 UTC`) של מאגרי הממשלה (`data.gov.il`, משרד החינוך ועיצומים).
   - `dear-child-monthly-dictionaries-etl` — סנכרון חודשי (1 בחודש `02:00 UTC`) של מילון כלל יישובי ורחובות ישראל.
   - `dear-child-annual-privacy-nullifier-reset` — איפוס שנתי (31 באוגוסט `03:00`) של `dedup_token` ומכסות (`D-34`).

---

### שלב ד': הרצת סנכרון ה-ETL הראשוני והגדרת ה-DNS
1. **רשומת DNS:** הפניית `A` / `CNAME` עבור הדומיין שנבחר (ברירת המחדל במניפסט: `yaldihayakar.hasadna.org.il`) אל כתובת ה-Ingress של `hasadna-k8s`.
2. **טעינת נתונים ראשונית מלאה (מיד לאחר עליית ה-Deployment הראשון):**
   פקודה זו מריצה סנכרון מלא (`ETL_SYNC_MODE=full`) וטוענת את כל ~37,000 המסגרות הרשמיות, מילוני הערים והרחובות (משך ריצה: ~2–4 דקות):

<div dir="ltr">

```bash
kubectl exec -it deploy/dear-child-app -n dear-child -- \
  env ETL_SYNC_MODE=full ETL_MAX_GEOCODE_PER_RUN=0 node dist/etl/run-sync.js
```

</div>

   לחלופין, ניתן להפעיל את ה-CronJobs הקיימים ישירות:

<div dir="ltr">

```bash
kubectl create job --from=cronjob/dear-child-daily-facilities-etl dear-child-init-daily -n dear-child
kubectl create job --from=cronjob/dear-child-weekly-gov-etl dear-child-init-weekly -n dear-child
```

</div>

3. **אימות עלייה ותקינות:**

<div dir="ltr">

```bash
curl -s https://yaldihayakar.hasadna.org.il/api/v1/health
curl -s "https://yaldihayakar.hasadna.org.il/api/v1/daycares?limit=1"
```

</div>

---

## 3. דרישות משאבים ותקציב חומרה (`Resource Footprint`)

| רכיב | CPU Request / Limit | Memory Request / Limit | נפח דיסק מוערך |
|---|---|---|---|
| `dear-child-app` (`2 Replicas`) | `150m` / `750m` (לכל Pod) | `256Mi` / `512Mi` (לכל Pod) | Stateless (`0 GB`) |
| `dear-child-weekly-official-etl` (`CronJob`) | `200m` / `1000m` (למשך ~3 דקות בשבוע) | `384Mi` / `768Mi` | Stateless (`0 GB`) |
| `PostgreSQL 17 + PostGIS` | `250m` / `1000m` | `512Mi` / `1Gi` | `5Gi` PVC (המאגר הארצי המלא צורך `< 350 MB`) |

---

## 4. כללי אבטחת מידע ופרטיות תפעוליים (`תקנות אבטחת מידע — רמה בסיסית`, `D-24`, `D-34`)

1. **פחות מ-10 מורשי גישה ל-`app_private`:** יש לוודא כי מספר בעלי ההרשאה הישירה למסד הנתונים ב-Production ול-Namespace `dear-child` אינו עולה על 9 אנשים (למניעת סיווג המאגר ברמת אבטחה בינונית).
2. **אי-שמירת לוגי IP של מדווחים:** במניפסט [`docs/k8s/service-and-ingress.yaml`](./k8s/service-and-ingress.yaml) מוגדרת אנוטציית `nginx.ingress.kubernetes.io/enable-access-log: "false"` למניעת קישור בין כתובת IP למועד שליחת דיווח מחיר.
3. **רוטציה שנתית של `SECRET_PEPPER` ב-31 באוגוסט (`D-34`):** בתום כל שנת לימודים, במקביל לריצת ה-`CronJob` השנתי (`dear-child-annual-privacy-nullifier-reset`) שמאפס את עמודת `dedup_token` ל-`NULL`, מומלץ לחולל ב-Vault ערך חדש עבור `SECRET_PEPPER` לקראת שנת הלימודים החדשה.
4. **ניהול בקרת פניות `"מצאתם טעות?"` דרך ה-CLI (`D-38`):** מורשי הגישה יכולים לבדוק ולטפל בפניות מובנות ישירות מהקונטיינר ללא צורך בפאנל ניהול וובי חשוף:

<div dir="ltr">

```bash
# צפייה בתור הפניות הממתינות לבקרה
kubectl exec -it deploy/dear-child-app -n dear-child -- node dist/cli/manage-corrections.js list

# אישור או דחיית פנייה לפי מזהה
kubectl exec -it deploy/dear-child-app -n dear-child -- node dist/cli/manage-corrections.js resolve <CORRECTION_UUID> approved "Verified against official registry"
```

</div>

</div>
