#!/usr/bin/env bash
# Test de la mida màxima de les pujades a nginx-proxy-manager (TG-96, criteri 4).
#
# Aixeca un nginx amb les confs versionades tal com les fa servir nginx-proxy-manager
# (`http_top.conf` a l'`http`; `security-headers.conf`, `static.conf` i `rate-limit.conf` dins
# del `server`, pestanya «Advanced»). NPM deixa passar cossos de fins a 2000 MB (`client_max_body_size` del seu nginx.conf); aquí
# s'afegeix a l'`http` per comprovar que les confs del host el rebaixen.
#
# Comprova:
#   1. Una publicació amb una imatge de 5 MB (el màxim de l'API) i el seu text arriba a l'API.
#   2. Un cos de més de 6 MB el rebutja el proxy amb 413, sense arribar a l'API, i amb el
#      problem+json de l'API (codi IMAGE_TOO_LARGE), tant a les publicacions (que passen pel
#      `location` de `rate-limit.conf`) com a la resta de rutes. L'`instance` és la ruta de
#      la publicació o `/`, mai text que hagi escrit el client (review de la PR #252).
#   3. La imatge de l'API crea /app/media de l'usuari de l'aplicació, perquè el volum
#      media_data nou hereti el propietari i l'API hi pugui escriure.
#
# Ús: bash infra/scripts/test-upload-size.sh   (cal Docker; la CI l'executa al job `proxy`)

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONF_DIR="$ROOT_DIR/infra/nginx-proxy-manager"
IMAGE="nginx:1.27-alpine"
NAME="perseida-upload-size-test"
PORT="${UPLOAD_SIZE_TEST_PORT:-18082}"
BASE="http://127.0.0.1:$PORT"

WORK_DIR="$(mktemp -d)"

# Git Bash a Windows: Docker Desktop necessita camins de Windows per als volums, i
# MSYS no ha de reescriure els camins del contenidor (/etc/nginx/...) a `docker run`.
host_path() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi
}
cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  docker logs "$NAME" 2>&1 | tail -20 >&2 || true
  exit 1
}

# 3. Sense Docker: el Dockerfile crea la carpeta abans de donar /app a l'usuari.
grep -q 'mkdir -p /app/media' "$ROOT_DIR/backend/Dockerfile" \
  || fail "el Dockerfile no crea /app/media (el volum media_data quedaria de root)"

cat >"$WORK_DIR/nginx.conf" <<'CONF'
events {}
http {
    # El valor del nginx.conf de nginx-proxy-manager 2.12.3.
    client_max_body_size 2000m;
    include /etc/nginx/perseida/http_top.conf;

    server {
        listen 8080;
        set $forward_scheme http;
        set $server 127.0.0.1;
        set $port 9000;

        include /etc/nginx/perseida/security-headers.conf;
        include /etc/nginx/perseida/static.conf;
        include /etc/nginx/perseida/rate-limit.conf;

        location / {
            proxy_pass $forward_scheme://$server:$port;
        }
    }

    # Upstream de prova en lloc de l'API: llegeix el cos i respon 201.
    server {
        listen 9000;
        client_max_body_size 0;
        location / {
            proxy_pass http://127.0.0.1:9001;
        }
    }
    server {
        listen 9001;
        location / {
            default_type application/json;
            return 201 '{"from":"api"}';
        }
    }
}
CONF

docker rm -f "$NAME" >/dev/null 2>&1 || true
MSYS_NO_PATHCONV=1 docker run -d --name "$NAME" \
  -v "$(host_path "$WORK_DIR/nginx.conf"):/etc/nginx/nginx.conf:ro" \
  -v "$(host_path "$CONF_DIR"):/etc/nginx/perseida:ro" \
  -p "127.0.0.1:$PORT:8080" \
  "$IMAGE" >/dev/null

ready=0
for _ in $(seq 1 30); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/health" || true)" = "201" ]; then
    ready=1
    break
  fi
  sleep 0.5
done
[ "$ready" = 1 ] || fail "nginx no arrenca amb les confs versionades"

POSTS="/api/events/00000000-0000-0000-0000-000000000000/posts"

# Escriu el cos de la resposta a $WORK_DIR/body i les capçaleres a $WORK_DIR/headers.
post_image() {
  local bytes="$1" path="${2:-$POSTS}"
  head -c "$bytes" /dev/zero >"$WORK_DIR/image.jpg"
  # A Windows, curl.exe necessita el camí de Windows del fitxer.
  curl -s -o "$(host_path "$WORK_DIR/body")" -D "$(host_path "$WORK_DIR/headers")" \
    -w '%{http_code}' \
    -F "text=Saturn" -F "image=@$(host_path "$WORK_DIR/image.jpg");type=image/jpeg" \
    "$BASE$path" || true
}

# El 413 del proxy té la forma dels errors de l'API (ADR-0018): l'app hi llegeix el codi.
assert_too_large() {
  local where="$1" instance="$2"
  grep -qi '^content-type: application/problem+json' "$WORK_DIR/headers" \
    || fail "el 413 ($where) no és application/problem+json"
  grep -q '"status":413' "$WORK_DIR/body" || fail "el 413 ($where) no porta status 413"
  grep -q '"code":"IMAGE_TOO_LARGE"' "$WORK_DIR/body" \
    || fail "el 413 ($where) no porta el codi IMAGE_TOO_LARGE"
  grep -Eq '"correlation_id":"[0-9a-f]{32}"' "$WORK_DIR/body" \
    || fail "el 413 ($where) no porta correlation_id"
  grep -qF "\"instance\":\"$instance\"," "$WORK_DIR/body"     || fail "el 413 ($where) no porta l'instance $instance: $(cat "$WORK_DIR/body")"
}

# 1. 5 MB, el màxim que accepta l'API, amb el text i les capçaleres del multipart.
code="$(post_image $((5 * 1024 * 1024)))"
[ "$code" = "201" ] || fail "una imatge de 5 MB no arriba a l'API (codi $code)"

# 2. Més de 6 MB: el proxy talla abans que l'API hagi de desar-lo al disc.
code="$(post_image $((6 * 1024 * 1024 + 1)))"
[ "$code" = "413" ] || fail "un cos de més de 6 MB no es rebutja amb 413 (codi $code)"
assert_too_large "publicacions" "$POSTS"

# El límit és de tot el host: fora de /api/events també respon problem+json.
code="$(post_image $((6 * 1024 * 1024 + 1)) /api/users/me)"
[ "$code" = "413" ] || fail "un cos de més de 6 MB fora de /api/events no dona 413 (codi $code)"
assert_too_large "resta de rutes" "/"

# Una ruta que no és la d'una publicació no arriba al cos: nginx no escapa el JSON.
code="$(post_image $((6 * 1024 * 1024 + 1)) '/api/events/%22%7D%2C%22x/posts')"
[ "$code" = "413" ] || fail "un cos de més de 6 MB a una ruta estranya no dona 413 (codi $code)"
assert_too_large "ruta amb cometes" "/"

echo "OK: mida de les pujades (fins a 6 MB)"
