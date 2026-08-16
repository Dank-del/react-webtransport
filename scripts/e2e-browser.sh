#!/usr/bin/env bash
set -Eeuo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DJANGO_DIR="$PROJECT_DIR/examples/django_echo"
BROWSER_DIR="$PROJECT_DIR/examples/browser"
CERT_DIR="$BROWSER_DIR/certs"
ARTIFACT_DIR="$BROWSER_DIR/e2e-artifacts"
AGENT_BROWSER_BIN="${AGENT_BROWSER_BIN:-$PROJECT_DIR/node_modules/.bin/agent-browser}"
BROWSER_EXECUTABLE_PATH="${BROWSER_EXECUTABLE_PATH:-}"
SESSION="react-webtransport-e2e-$$"
WT_SERVER_PID=""
VITE_PID=""

mkdir -p "$CERT_DIR" "$ARTIFACT_DIR"

cleanup() {
  exit_code=$?
  if [[ $exit_code -ne 0 ]]; then
    "$AGENT_BROWSER_BIN" --session "$SESSION" screenshot "$ARTIFACT_DIR/failure.png" || true
    "$AGENT_BROWSER_BIN" --session "$SESSION" errors > "$ARTIFACT_DIR/browser-errors.log" || true
    "$AGENT_BROWSER_BIN" --session "$SESSION" get text body > "$ARTIFACT_DIR/page-text.log" || true
  fi
  "$AGENT_BROWSER_BIN" --session "$SESSION" close || true
  if [[ -n "$VITE_PID" ]]; then kill "$VITE_PID" 2>/dev/null || true; fi
  if [[ -n "$WT_SERVER_PID" ]]; then kill "$WT_SERVER_PID" 2>/dev/null || true; fi
  wait "$VITE_PID" "$WT_SERVER_PID" 2>/dev/null || true
  exit "$exit_code"
}
trap cleanup EXIT

uv sync --project "$DJANGO_DIR"
if [[ ! -f "$CERT_DIR/localhost.crt" || ! -f "$CERT_DIR/localhost.key" ]]; then
  CERT_DIR="$CERT_DIR" uv run --project "$DJANGO_DIR" python -c \
    'import os; from pywebtransport.utils import generate_self_signed_cert; generate_self_signed_cert(hostname="localhost", output_dir=os.environ["CERT_DIR"], validity_days=13)'
fi

VITE_CERTIFICATE_HASH="$(openssl x509 -in "$CERT_DIR/localhost.crt" -outform der | openssl dgst -sha256 -binary | base64 -w0)"
CERTIFICATE_SPKI_HASH="$(openssl x509 -in "$CERT_DIR/localhost.crt" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64 -w0)"
export VITE_CERTIFICATE_HASH
export VITE_WEBTRANSPORT_URL="https://127.0.0.1:4433/wt/echo/"

node "$PROJECT_DIR/scripts/e2e-server.mjs" "$CERT_DIR/localhost.crt" "$CERT_DIR/localhost.key" \
  > "$ARTIFACT_DIR/webtransport-server.log" 2>&1 &
WT_SERVER_PID=$!
bunx vite --config "$PROJECT_DIR/vite.config.ts" \
  > "$ARTIFACT_DIR/vite.log" 2>&1 &
VITE_PID=$!

for _attempt in {1..80}; do
  if curl --fail --silent http://127.0.0.1:4173/ > /dev/null && ss -lun | grep -q ':4433 '; then
    break
  fi
  if ! kill -0 "$WT_SERVER_PID" "$VITE_PID" 2>/dev/null; then
    echo "A local E2E server exited before becoming ready."
    exit 1
  fi
  sleep 0.25
done

curl --fail --silent http://127.0.0.1:4173/ > /dev/null
ss -lun | grep -q ':4433 '

browser_options=(--session "$SESSION")
if [[ -n "$BROWSER_EXECUTABLE_PATH" ]]; then
  browser_options+=(--executable-path "$BROWSER_EXECUTABLE_PATH")
fi

"$AGENT_BROWSER_BIN" "${browser_options[@]}" \
  --args "--origin-to-force-quic-on=127.0.0.1:4433,--ignore-certificate-errors-spki-list=$CERTIFICATE_SPKI_HASH,--log-net-log=$ARTIFACT_DIR/netlog.json,--net-log-capture-mode=Everything" \
  open --enable react-devtools http://127.0.0.1:4173/
"$AGENT_BROWSER_BIN" --session "$SESSION" snapshot -i
"$AGENT_BROWSER_BIN" --session "$SESSION" find role button click --name "Connect"
"$AGENT_BROWSER_BIN" --session "$SESSION" wait --text "connected"
"$AGENT_BROWSER_BIN" --session "$SESSION" snapshot -i

"$AGENT_BROWSER_BIN" --session "$SESSION" find role button click --name "Send raw datagram"
"$AGENT_BROWSER_BIN" --session "$SESSION" wait --text "hello raw"
"$AGENT_BROWSER_BIN" --session "$SESSION" snapshot -i

"$AGENT_BROWSER_BIN" --session "$SESSION" find role button click --name "Send JSON datagram"
"$AGENT_BROWSER_BIN" --session "$SESSION" wait --text '{"kind":"json","ok":true}'
"$AGENT_BROWSER_BIN" --session "$SESSION" snapshot -i

"$AGENT_BROWSER_BIN" --session "$SESSION" find role button click --name "Send bidirectional stream"
"$AGENT_BROWSER_BIN" --session "$SESSION" wait --text "hello stream"
"$AGENT_BROWSER_BIN" --session "$SESSION" snapshot -i
"$AGENT_BROWSER_BIN" --session "$SESSION" screenshot "$ARTIFACT_DIR/success.png"
"$AGENT_BROWSER_BIN" --session "$SESSION" errors
