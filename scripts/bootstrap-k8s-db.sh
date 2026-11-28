#!/usr/bin/env bash
# ==============================================================================
# bootstrap-k8s-db.sh — הקמה חד-פעמית של PostgreSQL 17 + PostGIS ו-3 Roles ל-"ילדי היקר"
#
# שימוש:
#   PGADMIN_URL="postgresql://postgres:<ADMIN_PASS>@<DB_HOST>:5432/postgres" \
#     ./scripts/bootstrap-k8s-db.sh
#
# משתנים אופציונליים:
#   DB_NAME="dear_child"
#   RO_PASSWORD / WRITE_PASSWORD / ETL_PASSWORD (נוצרים אוטומטית אם לא סופקו)
# ==============================================================================
set -euo pipefail

if [[ -z "${PGADMIN_URL:-}" ]]; then
  echo "ERROR: Missing PGADMIN_URL." >&2
  echo "Usage: PGADMIN_URL='postgresql://postgres:<PASS>@<HOST>:5432/postgres' $0" >&2
  exit 1
fi

command -v psql >/dev/null 2>&1 || { echo "ERROR: psql is required." >&2; exit 1; }

gen_pass() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 20
  else
    head -c 20 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

DB_NAME="${DB_NAME:-dear_child}"
RO_PASSWORD="${RO_PASSWORD:-$(gen_pass)}"
WRITE_PASSWORD="${WRITE_PASSWORD:-$(gen_pass)}"
ETL_PASSWORD="${ETL_PASSWORD:-$(gen_pass)}"

# מחליף את שם ה-DB בסוף ה-URL ל-DB_NAME
TARGET_DB_URL="${PGADMIN_URL%/*}/${DB_NAME}"

echo "[1/3] Ensuring database '${DB_NAME}' exists..."
DB_EXISTS="$(psql "$PGADMIN_URL" -tAc "SELECT 1 FROM pg_database WHERE datname='${DB_NAME}'")"
if [[ "$DB_EXISTS" != "1" ]]; then
  psql "$PGADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"${DB_NAME}\";"
fi

echo "[2/3] Installing extensions (postgis, pg_trgm, pgcrypto) and creating/updating 3 roles..."
psql "$TARGET_DB_URL" -v ON_ERROR_STOP=1 <<SQL
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO \$\$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_public_ro') THEN
    CREATE ROLE app_public_ro LOGIN PASSWORD '${RO_PASSWORD}';
  ELSE
    ALTER ROLE app_public_ro LOGIN PASSWORD '${RO_PASSWORD}';
  END IF;

  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_backend_write') THEN
    CREATE ROLE app_backend_write LOGIN PASSWORD '${WRITE_PASSWORD}';
  ELSE
    ALTER ROLE app_backend_write LOGIN PASSWORD '${WRITE_PASSWORD}';
  END IF;

  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_etl') THEN
    CREATE ROLE app_etl LOGIN PASSWORD '${ETL_PASSWORD}';
  ELSE
    ALTER ROLE app_etl LOGIN PASSWORD '${ETL_PASSWORD}';
  END IF;
END
\$\$;

GRANT CREATE ON DATABASE "${DB_NAME}" TO app_etl;
GRANT ALL ON SCHEMA public TO app_etl;
SQL

# חילוץ host:port מה-URL לצורך הדפסת משתני הסביבה המוכנים
HOST_PORT="$(echo "$PGADMIN_URL" | sed -E 's|^postgres(ql)?://([^@]+@)?([^/]+)/.*|\3|')"

echo "[3/3] Database bootstrap completed successfully."
echo ""
echo "# Export these variables before running ./scripts/deploy-k8s.sh:"
echo "export DATABASE_PUBLIC_RO_URL=\"postgresql://app_public_ro:${RO_PASSWORD}@${HOST_PORT}/${DB_NAME}\""
echo "export DATABASE_BACKEND_WRITE_URL=\"postgresql://app_backend_write:${WRITE_PASSWORD}@${HOST_PORT}/${DB_NAME}\""
echo "export DATABASE_ETL_URL=\"postgresql://app_etl:${ETL_PASSWORD}@${HOST_PORT}/${DB_NAME}\""
