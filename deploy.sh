#!/usr/bin/env bash
# One-command deploy to Cloud Run. Safe to run again after every change.
#
# Usage:
#   export PROJECT_ID=my-gcp-project
#   export GEMINI_API_KEY=...        # needed the first time (or to rotate the key)
#   export SAFE_BROWSING_API_KEY=... # optional: turns on the link check
#   ./deploy.sh
#
# Optional: REGION (default asia-south1), SERVICE (default nazar),
#           GEMINI_MODEL, GEMINI_SCORE_MODEL, GEMINI_TTS_MODEL
set -euo pipefail

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null)}"
REGION="${REGION:-asia-south1}"
SERVICE="${SERVICE:-nazar}"
SECRET="${SECRET:-gemini-api-key}"
GEMINI_MODEL="${GEMINI_MODEL:-gemini-3.5-flash-lite}"
GEMINI_FALLBACK_MODELS="${GEMINI_FALLBACK_MODELS:-gemini-3.1-flash-lite,gemini-3.5-flash,gemini-4-helium}"
GEMINI_SCORE_MODEL="${GEMINI_SCORE_MODEL-gemini-4-helium}"
GEMINI_THINKING="${GEMINI_THINKING:-low}"
GEMINI_THINKING_SCORE="${GEMINI_THINKING_SCORE:-low}"
GEMINI_TTS_MODEL="${GEMINI_TTS_MODEL:-gemini-3.8-flash-lite-tts}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Set PROJECT_ID or run: gcloud config set project YOUR_PROJECT_ID" >&2
  exit 1
fi
gcloud config set project "${PROJECT_ID}" >/dev/null

echo "==> Enabling APIs (first run can take a minute)"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com >/dev/null

# put_secret NAME VALUE: create the secret, or add a new version if a value is given
put_secret() {
  local name="$1" value="$2"
  if ! gcloud secrets describe "${name}" >/dev/null 2>&1; then
    [[ -z "${value}" ]] && return 1
    printf "%s" "${value}" | gcloud secrets create "${name}" --data-file=- >/dev/null
  elif [[ -n "${value}" ]]; then
    printf "%s" "${value}" | gcloud secrets versions add "${name}" --data-file=- >/dev/null
  fi
  gcloud secrets add-iam-policy-binding "${name}" \
    --member="serviceAccount:${RUNTIME_SA}" \
    --role="roles/secretmanager.secretAccessor" >/dev/null
}

PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)')"
RUNTIME_SA="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"

echo "==> Configuring secrets"
if ! put_secret "${SECRET}" "${GEMINI_API_KEY:-}"; then
  echo "Secret '${SECRET}' doesn't exist yet. Export GEMINI_API_KEY and run again." >&2
  exit 1
fi
SECRETS="GEMINI_API_KEY=${SECRET}:latest"

SB_SECRET="${SB_SECRET:-safe-browsing-api-key}"
if [[ -n "${SAFE_BROWSING_API_KEY:-}" ]]; then
  gcloud services enable safebrowsing.googleapis.com >/dev/null
fi
if put_secret "${SB_SECRET}" "${SAFE_BROWSING_API_KEY:-}"; then
  SECRETS="${SECRETS},SAFE_BROWSING_API_KEY=${SB_SECRET}:latest"
  echo "    Link check: on"
else
  echo "    Link check: off (export SAFE_BROWSING_API_KEY to turn it on)"
fi

# "^@^" makes "@" the separator, so the comma-separated backup model list stays one value.
ENV_VARS="^@^GEMINI_MODEL=${GEMINI_MODEL}@GEMINI_FALLBACK_MODELS=${GEMINI_FALLBACK_MODELS}@GEMINI_SCORE_MODEL=${GEMINI_SCORE_MODEL}@GEMINI_THINKING=${GEMINI_THINKING}@GEMINI_THINKING_SCORE=${GEMINI_THINKING_SCORE}@GEMINI_TTS_MODEL=${GEMINI_TTS_MODEL}"

echo "==> Building and deploying '${SERVICE}' to ${REGION}"
gcloud run deploy "${SERVICE}" \
  --source . \
  --region "${REGION}" \
  --allow-unauthenticated \
  --set-secrets "${SECRETS}" \
  --set-env-vars "${ENV_VARS}" \
  --memory 512Mi \
  --timeout 300 \
  --min-instances 0 \
  --max-instances 5

URL="$(gcloud run services describe "${SERVICE}" --region "${REGION}" --format='value(status.url)')"
echo "==> Deployed: ${URL}"
echo "==> Health check:"
curl -fsS "${URL}/api/health" && echo
