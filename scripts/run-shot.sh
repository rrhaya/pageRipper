#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DEFAULT_CONFIG="${ROOT_DIR}/profiles/sample.yaml"

CONFIG_PATH="${PAGERIPPER_CONFIG:-${DEFAULT_CONFIG}}"
DEBUG_PORT="${PAGERIPPER_DEBUG_PORT:-9222}"
MODE="${PAGERIPPER_MODE:-SHOT}"
MAX_PAGES="${PAGERIPPER_MAX_PAGES:-600}"
LOG_LEVEL="${PAGERIPPER_LOG_LEVEL:-info}"
CHROME_BIN="${PAGERIPPER_CHROME_BIN:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
CHROME_PROFILE="${PAGERIPPER_CHROME_PROFILE:-${HOME}/.pageripper/chrome-profile}"
CDP_WAIT_SECONDS="${PAGERIPPER_CDP_WAIT_SECONDS:-20}"

usage() {
  cat <<'EOF'
Usage:
  npm run shot
  npm run shot -- --config ./profiles/sample.yaml --max-pages 50

Env override (optional):
  PAGERIPPER_DEBUG_PORT=9222
  PAGERIPPER_CHROME_PROFILE=$HOME/.pageripper/chrome-profile
  PAGERIPPER_CHROME_BIN=/Applications/Google Chrome.app/Contents/MacOS/Google Chrome
EOF
}

EXTRA_ARGS=()
while (($# > 0)); do
  case "$1" in
    --config)
      CONFIG_PATH="$2"
      shift 2
      ;;
    --debug-port)
      DEBUG_PORT="$2"
      shift 2
      ;;
    --mode)
      MODE="$2"
      shift 2
      ;;
    --max-pages)
      MAX_PAGES="$2"
      shift 2
      ;;
    --log-level)
      LOG_LEVEL="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    --)
      shift
      EXTRA_ARGS+=("$@")
      break
      ;;
    *)
      EXTRA_ARGS+=("$1")
      shift
      ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "[pageRipper] node command not found. Install Node.js first."
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  echo "[pageRipper] npm command not found. Install Node.js first."
  exit 1
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "[pageRipper] curl command not found. Install curl first."
  exit 1
fi

cd "${ROOT_DIR}"

if [[ ! -f "${CONFIG_PATH}" ]]; then
  echo "[pageRipper] config file not found: ${CONFIG_PATH}"
  exit 1
fi

cdp_alive() {
  curl -fsS "http://127.0.0.1:${DEBUG_PORT}/json/version" >/dev/null 2>&1
}

start_debug_chrome() {
  mkdir -p "${CHROME_PROFILE}"
  if [[ -x "${CHROME_BIN}" ]]; then
    nohup "${CHROME_BIN}" \
      --remote-debugging-port="${DEBUG_PORT}" \
      --user-data-dir="${CHROME_PROFILE}" \
      --no-first-run \
      --no-default-browser-check \
      >/dev/null 2>&1 &
  else
    open -na "Google Chrome" --args \
      --remote-debugging-port="${DEBUG_PORT}" \
      --user-data-dir="${CHROME_PROFILE}" \
      --no-first-run \
      --no-default-browser-check
  fi
}

if ! cdp_alive; then
  echo "[pageRipper] CDP endpoint not active on port ${DEBUG_PORT}. Starting dedicated Chrome..."
  start_debug_chrome

  for _ in $(seq 1 "${CDP_WAIT_SECONDS}"); do
    if cdp_alive; then
      break
    fi
    sleep 1
  done
fi

if ! cdp_alive; then
  echo "[pageRipper] CDP endpoint is still unavailable: http://127.0.0.1:${DEBUG_PORT}/json/version"
  echo "[pageRipper] Open Chrome manually with --remote-debugging-port=${DEBUG_PORT} and retry."
  exit 1
fi

npm run dev -- run \
  --config "${CONFIG_PATH}" \
  --debug-port "${DEBUG_PORT}" \
  --mode "${MODE}" \
  --max-pages "${MAX_PAGES}" \
  --log-level "${LOG_LEVEL}" \
  "${EXTRA_ARGS[@]}"
