<div dir="rtl">

# ילדי היקר (`Yaldi HaYakar`)

> **ארגון גג:** [הסדנא לידע ציבורי (ע"ר)](https://www.hasadna.org.il/) · **שותף אסטרטגי:** ועד ההורים הארצי · **קוד מקור:** [`hasadna/dear_child`](https://github.com/hasadna/dear_child)

פלטפורמת קוד פתוח לשקיפות מחירים, רישוי ופיקוח של מסגרות גיל רך (`0–6`) בישראל — מפה וטבלה להורים, **Public REST API**, ייצוא `XLSX/CSV`, ושרת **MCP** לסוכני AI, בסינרגיה עם **[מפת הטף](https://www.tafmap.org.il/)**.

---

## ארכיטקטורה בקצרה

- **קונטיינר יחיד (`ghcr.io/hasadna/dear_child:latest`):** נבנה אוטומטית ב-GitHub Actions בכל Push ל-`main` (`node:22-alpine`, Non-Root `UID 1000`, פורט `3000`). מגיש את ה-Frontend (`/`), `/api/v1/*`, `/mcp` ו-`/api/v1/health`, ומשמש גם למיגרציות ול-ETL.
- **מסד נתונים:** `PostgreSQL 17 + PostGIS 3.4` (`postgis`, `pg_trgm`, `pgcrypto`).

---

## פריסה בקלאסטר הסדנא

לאחר שהבדיקות ב-`main` עוברות, GitHub Actions מפרסם את התמונה גם בתג של מזהה הקומיט המלא. פעולת הפריסה המשותפת של הסדנא מעדכנת את `appImage` בקובץ `apps/dear-child/values-hasadna-auto-updated.yaml` במאגר `hasadna-k8s`. משם `Argo CD` מריץ מיגרציות וטעינת מילונים לפני עדכון השרת והמשימות המתוזמנות.

להקמה הראשונה יש להכין מסד `PostgreSQL 17` עם `PostGIS`, שלושה משתמשי מסד, סודות ב-`Vault` ומפתח `HASADNA_K8S_DEPLOY_KEY` עבור תהליך הפריסה. סדר ההקמה, טעינת הנתונים הראשונה ובדיקות התקינות מפורטים ב[מדריך התפעול של הסדנא](https://github.com/hasadna/hasadna-k8s/tree/master/apps/dear-child).

קובצי [`docs/k8s/`](./docs/k8s/) והסקריפט [`deploy-k8s.sh`](./scripts/deploy-k8s.sh) מיועדים לפריסה עצמאית בקלאסטר אחר.

---

## הרצה מקומית (`Docker Compose`)

דורש `Docker` בלבד — בונה, מריץ מיגרציות, טוען את המסגרות הרשמיות (אם ה-DB ריק) ומאמת `/api/v1/health`:

- **Linux / macOS / WSL / Git Bash:**

<div dir="ltr">

```bash
./scripts/start-local.sh
```

</div>

- **Windows:**

<div dir="ltr">

```bat
scripts\start-local.bat
```

</div>

פתוח בדפדפן בכתובת **`http://localhost:3000`** · עצירה: `docker compose down`.

---

## בדיקות ובנייה (`Development / CI`)

<div dir="ltr">

```bash
cd backend && npm ci && npm test && npm run build
cd ../frontend && npm ci && npm test && npm run build
```

</div>

---

## מבנה הריפו

| נתיב | תיאור |
|---|---|
| [`scripts/`](./scripts/) | סקריפטי Plug & Play: [`bootstrap-k8s-db.sh`](./scripts/bootstrap-k8s-db.sh), [`deploy-k8s.sh`](./scripts/deploy-k8s.sh), [`start-local.sh`](./scripts/start-local.sh), [`start-local.bat`](./scripts/start-local.bat), [`stop-local.bat`](./scripts/stop-local.bat). |
| [`docs/k8s/`](./docs/k8s/) ו-[`docs/07_deployment_guide_hasadna_k8s.md`](./docs/07_deployment_guide_hasadna_k8s.md) | מניפסטי `Kubernetes / ArgoCD / Vault` ומדריך DevOps מורחב. |
| [`Dockerfile`](./Dockerfile), [`docker-compose.yml`](./docker-compose.yml), [`.env.example`](./.env.example), [`.github/workflows/ci-cd.yml`](./.github/workflows/ci-cd.yml) | קונטיינר מאוחד ו-CI/CD ל-GHCR. |
| [`backend/`](./backend/) | שרת `Fastify` (`/api/v1/*`, `/mcp`), מיגרציות SQL, אימות `Zero-PII` וצינור ה-ETL הארצי. |
| [`frontend/`](./frontend/) | ממשק `React 19 + Vite` (מפת `Leaflet + Supercluster`, טבלה נגישה `ת"י 5568 AA`, חיפוש רב-קטגוריאלי, רדיוס כתובת ואשף דיווח הורים). |
| [`docs/`](./docs/) ו-[`research/`](./research/) | איפיון, יומן החלטות (`D-01`–`D-38`), צ'קליסט טרום-השקה ([`docs/08`](./docs/08_mvp_gaps_and_pre_launch_checklist.md)) ודוחות מחקר. |

</div>
