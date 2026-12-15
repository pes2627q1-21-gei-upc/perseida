#!/usr/bin/env bash
set -Eeuo pipefail

COMPOSE_FILE="${E2E_COMPOSE_FILE:-infra/docker-compose.e2e.yml}"
PROBE_NAME="tg924-media-integration-probe.txt"
PROBE_CONTENT="TG-924 disposable media integration probe"
GATEWAY_PATH="/media/posts/${PROBE_NAME}"

cleanup() {
  docker compose -f "$COMPOSE_FILE" exec -T api \
    sh -c 'rm -f "/app/media/posts/$1"' sh "$PROBE_NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker compose -f "$COMPOSE_FILE" exec -T api sh -eu -c '
  test "$(id -u)" -eq 1001
  mkdir -p /app/media/posts
  printf "%s" "$1" > "/app/media/posts/$2"
' sh "$PROBE_CONTENT" "$PROBE_NAME"

served_content="$(curl --fail --silent --show-error --retry 5 --retry-connrefused \
  --retry-delay 1 "http://127.0.0.1:8000${GATEWAY_PATH}")"
if [[ "$served_content" != "$PROBE_CONTENT" ]]; then
  echo "::error::The E2E gateway returned unexpected media content" >&2
  exit 1
fi

if docker compose -f "$COMPOSE_FILE" exec -T gateway \
  sh -c 'printf x > "/media/posts/$1"' sh "$PROBE_NAME" >/dev/null 2>&1; then
  echo "::error::The E2E gateway media mount is writable" >&2
  exit 1
fi

echo "E2E media integration passed: API uid 1001 writes, gateway serves, gateway mount is read-only"
