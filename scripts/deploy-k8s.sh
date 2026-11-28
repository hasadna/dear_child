#!/usr/bin/env bash
# ==============================================================================
# deploy-k8s.sh — פריסה Plug & Play של "ילדי היקר" לקלאסטר הסדנא (hasadna-k8s)
#
# עובד גם ללא GOOGLE_CLIENT_ID / TURNSTILE_SECRET_KEY (מפה, חיפוש, API ו-MCP פועלים מלא).
# מפתחות SECRET_PEPPER ו-QUOTA_PEPPER_SEPARATE נוצרים אוטומטית אם לא סופקו.
#
# שימוש בסיסי (kubectl ישיר):
#   DATABASE_URL="postgresql://user:pass@host:5432/dear_child" ./scripts/deploy-k8s.sh
#
# שימוש עם 3 Roles מופרדים + Vault + ArgoCD:
#   DATABASE_PUBLIC_RO_URL="..." DATABASE_BACKEND_WRITE_URL="..." DATABASE_ETL_URL="..." \
#     ./scripts/deploy-k8s.sh --argocd
#
# דגלים אופציונליים:
#   --argocd              הזנת סודות ל-HashiCorp Vault ופריסה דרך docs/k8s/argocd-application.yaml
#   --vault-path <path>   נתיב Vault (ברירת מחדל: secret/hasadna/dear-child)
#   --namespace <ns>      Namespace בקלאסטר (ברירת מחדל: dear-child)
#   --skip-etl            דילוג על טעינת ה-ETL הראשונית בסוף הפריסה
#   --dry-run             הדפסת הפעולות בלבד ללא שינוי בקלאסטר
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

USE_ARGOCD=false
SKIP_ETL=false
DRY_RUN=false
NAMESPACE="${NAMESPACE:-dear-child}"
VAULT_PATH="${VAULT_PATH:-secret/hasadna/dear-child}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --argocd) USE_ARGOCD=true; shift ;;
    --vault-path) VAULT_PATH="$2"; shift 2 ;;
    --namespace) NAMESPACE="$2"; shift 2 ;;
    --skip-etl) SKIP_ETL=true; shift ;;
    --dry-run) DRY_RUN=true; shift ;;
    -h|--help)
      sed -n '2,23p' "$0"
      exit 0
      ;;
    *)
      echo "ERROR: Unknown flag: $1" >&2
      exit 1
      ;;
  esac
done

gen_hex32() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

DATABASE_PUBLIC_RO_URL="${DATABASE_PUBLIC_RO_URL:-${DATABASE_URL:-}}"
DATABASE_BACKEND_WRITE_URL="${DATABASE_BACKEND_WRITE_URL:-${DATABASE_URL:-}}"
DATABASE_ETL_URL="${DATABASE_ETL_URL:-${DATABASE_URL:-}}"

if [[ -z "$DATABASE_PUBLIC_RO_URL" || -z "$DATABASE_BACKEND_WRITE_URL" || -z "$DATABASE_ETL_URL" ]]; then
  echo "ERROR: Set DATABASE_URL (or all three: DATABASE_PUBLIC_RO_URL, DATABASE_BACKEND_WRITE_URL, DATABASE_ETL_URL)." >&2
  exit 1
fi

SECRET_PEPPER="${SECRET_PEPPER:-$(gen_hex32)}"
QUOTA_PEPPER_SEPARATE="${QUOTA_PEPPER_SEPARATE:-$(gen_hex32)}"
GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-}"
TURNSTILE_SECRET_KEY="${TURNSTILE_SECRET_KEY:-}"

run_cmd() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

if [[ "$USE_ARGOCD" == "true" ]]; then
  if [[ "$DRY_RUN" == "false" ]]; then
    command -v vault >/dev/null 2>&1 || { echo "ERROR: vault CLI is required for --argocd mode." >&2; exit 1; }
    command -v kubectl >/dev/null 2>&1 || { echo "ERROR: kubectl is required." >&2; exit 1; }
  fi

  echo "[1/3] Writing secrets to HashiCorp Vault (${VAULT_PATH})..."
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] vault kv put ${VAULT_PATH} DATABASE_PUBLIC_RO_URL=*** DATABASE_BACKEND_WRITE_URL=*** DATABASE_ETL_URL=*** SECRET_PEPPER=*** QUOTA_PEPPER_SEPARATE=*** GOOGLE_CLIENT_ID='${GOOGLE_CLIENT_ID}' TURNSTILE_SECRET_KEY=***"
  else
    vault kv put "$VAULT_PATH" \
      DATABASE_PUBLIC_RO_URL="$DATABASE_PUBLIC_RO_URL" \
      DATABASE_BACKEND_WRITE_URL="$DATABASE_BACKEND_WRITE_URL" \
      DATABASE_ETL_URL="$DATABASE_ETL_URL" \
      SECRET_PEPPER="$SECRET_PEPPER" \
      QUOTA_PEPPER_SEPARATE="$QUOTA_PEPPER_SEPARATE" \
      GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" \
      TURNSTILE_SECRET_KEY="$TURNSTILE_SECRET_KEY"
  fi

  echo "[2/3] Registering ArgoCD Application..."
  run_cmd kubectl apply -f "${REPO_ROOT}/docs/k8s/argocd-application.yaml"

  echo "[3/3] ArgoCD Application applied."
  echo "Once ArgoCD finishes PreSync + Deployment rollout, run initial ETL if needed:"
  echo "  kubectl exec -it deploy/dear-child-app -n ${NAMESPACE} -- env ETL_SYNC_MODE=full ETL_MAX_GEOCODE_PER_RUN=0 node dist/etl/run-sync.js"
  exit 0
fi

if [[ "$DRY_RUN" == "false" ]]; then
  command -v kubectl >/dev/null 2>&1 || { echo "ERROR: kubectl is required." >&2; exit 1; }
fi

echo "[1/5] Creating namespace '${NAMESPACE}' and secret 'dear-child-secrets'..."
if [[ "$DRY_RUN" == "true" ]]; then
  echo "[dry-run] kubectl create namespace ${NAMESPACE} --dry-run=client -o yaml | kubectl apply -f -"
  echo "[dry-run] kubectl create secret generic dear-child-secrets -n ${NAMESPACE} (with DB URLs, generated peppers, optional OIDC/Turnstile)"
else
  kubectl create namespace "$NAMESPACE" --dry-run=client -o yaml | kubectl apply -f -
  kubectl create secret generic dear-child-secrets \
    -n "$NAMESPACE" \
    --from-literal=DATABASE_PUBLIC_RO_URL="$DATABASE_PUBLIC_RO_URL" \
    --from-literal=DATABASE_BACKEND_WRITE_URL="$DATABASE_BACKEND_WRITE_URL" \
    --from-literal=DATABASE_ETL_URL="$DATABASE_ETL_URL" \
    --from-literal=SECRET_PEPPER="$SECRET_PEPPER" \
    --from-literal=QUOTA_PEPPER_SEPARATE="$QUOTA_PEPPER_SEPARATE" \
    --from-literal=GOOGLE_CLIENT_ID="$GOOGLE_CLIENT_ID" \
    --from-literal=TURNSTILE_SECRET_KEY="$TURNSTILE_SECRET_KEY" \
    --dry-run=client -o yaml | kubectl apply -f -
fi

echo "[2/5] Applying Kubernetes Deployment, Service, Ingress, and CronJobs..."
run_cmd kubectl apply -n "$NAMESPACE" -f "${REPO_ROOT}/docs/k8s/deployment.yaml"
run_cmd kubectl apply -n "$NAMESPACE" -f "${REPO_ROOT}/docs/k8s/service-and-ingress.yaml"
run_cmd kubectl apply -n "$NAMESPACE" -f "${REPO_ROOT}/docs/k8s/jobs-migrate-and-etl.yaml"

echo "[3/5] Waiting for 'dear-child-app' Deployment rollout..."
run_cmd kubectl rollout status deployment/dear-child-app -n "$NAMESPACE" --timeout=180s

echo "[4/5] Running DB migrations and baseline dictionary seed..."
run_cmd kubectl exec deploy/dear-child-app -n "$NAMESPACE" -- sh -c "node dist/db/migrate.js && node dist/db/seed-dictionaries.js"

if [[ "$SKIP_ETL" == "false" ]]; then
  echo "[5/5] Running initial full official ETL sync (~2-4 minutes)..."
  run_cmd kubectl exec deploy/dear-child-app -n "$NAMESPACE" -- env ETL_SYNC_MODE=full ETL_MAX_GEOCODE_PER_RUN=0 node dist/etl/run-sync.js
else
  echo "[5/5] Skipping initial ETL (--skip-etl)."
fi

echo "Deployment complete. Verify health:"
echo "  kubectl exec deploy/dear-child-app -n ${NAMESPACE} -- wget -qO- http://127.0.0.1:3000/api/v1/health"
