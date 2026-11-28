#!/usr/bin/env bash
# ==============================================================================
# start-local.sh — הרמה מקומית Plug & Play של "ילדי היקר" ב-Docker Compose
#
# שימוש:
#   ./scripts/start-local.sh          # מרים Docker, מריץ מיגרציות, וטוען ETL אוטומטית אם ה-DB ריק
#   ./scripts/start-local.sh --sync   # כופה סנכרון ETL מלא גם אם כבר קיימים נתונים
#   ./scripts/start-local.sh --no-etl # מדלג על טעינת ETL
# ==============================================================================
set -euo pipefail

FORCE_SYNC=false
SKIP_ETL=false

for arg in "$@"; do
  case "$arg" in
    --sync) FORCE_SYNC=true ;;
    --no-etl) SKIP_ETL=true ;;
    *) echo "ERROR: Unknown argument: $arg" >&2; exit 1 ;;
  esac
done

echo "[1/4] Building and starting PostgreSQL+PostGIS and Dear Child app..."
docker compose up -d --build

echo "[2/4] Running SQL migrations and baseline dictionary seed..."
docker compose exec -T app npm run db:migrate
docker compose exec -T app npm run db:seed

if [[ "$SKIP_ETL" == "false" ]]; then
  COUNT="$(docker compose exec -T db psql -U postgres -d dear_child -tAc "SELECT COUNT(*) FROM public.daycares;" | tr -d '[:space:]')"
  if [[ "$FORCE_SYNC" == "true" || "${COUNT:-0}" == "0" ]]; then
    echo "[3/4] Loading nationwide official daycares via ETL (~2-4 minutes)..."
    docker compose exec -T -e ETL_SYNC_MODE=full -e ETL_MAX_GEOCODE_PER_RUN=0 app npm run etl:sync
  else
    echo "[3/4] Found ${COUNT} daycares already loaded in DB (pass --sync to force refresh)."
  fi
else
  echo "[3/4] Skipping ETL (--no-etl)."
fi

echo "[4/4] Verifying health endpoint..."
for i in 1 2 3 4 5; do
  if HEALTH="$(docker compose exec -T app wget -qO- http://127.0.0.1:3000/api/v1/health 2>/dev/null)"; then
    echo "$HEALTH"
    echo "Ready at http://localhost:3000"
    exit 0
  fi
  sleep 1
done
echo "ERROR: Health check failed on http://127.0.0.1:3000/api/v1/health" >&2
exit 1
