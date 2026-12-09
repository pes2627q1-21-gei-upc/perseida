#!/usr/bin/env bash
# Test de les capçaleres del panell d'administració per a expo-sqlite a la web (TG-66).
#
# Aixeca un nginx amb `static.conf` dins del `server`, com a la pestanya «Advanced» de
# nginx-proxy-manager, amb el `mime.types` de la imatge de NPM del Compose (no té `wasm`) i
# un paquet de prova muntat a /admin, com el volum `admin_dist`.
#
# Comprova:
#   1. /admin/ envia les capçaleres que aïllen la pàgina (`crossOriginIsolated` al navegador; aquí no es pot executar): COOP same-origin i COEP
#      credentialless (no require-corp: les imatges de tercers sense CORP es continuen veient).
#   2. La CSP permet compilar WebAssembly ('wasm-unsafe-eval') i res més: ni 'unsafe-eval'
#      ni 'unsafe-inline' a script-src, i la resta de capçaleres del panell hi continuen.
#      A més, worker-src 'self' blob: (amb la pàgina aïllada, Expo crea el worker d'expo-sqlite des
#      d'un blob:, i sense aquesta directiva s'aplica script-src, que no el permet).
#   3. Els `.wasm` del paquet surten amb `application/wasm` i amb les mateixes capçaleres; un
#      `.wasm` que no hi és dona 404 (no l'index.html); la resta de tipus no canvien i les rutes
#      de l'SPA continuen tornant l'index.html.
#
# Ús: bash infra/scripts/test-admin-headers.sh   (cal Docker; la CI l'executa al job `proxy`)

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONF_DIR="$ROOT_DIR/infra/nginx-proxy-manager"
IMAGE="nginx:1.27-alpine"
NPM_IMAGE="$(grep -o 'jc21/nginx-proxy-manager:[^"[:space:]]*' "$ROOT_DIR/infra/docker-compose.yml" | head -1)"
NAME="perseida-admin-headers-test"
PORT="${ADMIN_HEADERS_TEST_PORT:-18082}"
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

[ -n "$NPM_IMAGE" ] || fail "no trobo la imatge de nginx-proxy-manager a infra/docker-compose.yml"

# El mime.types de NPM, no el de la imatge nginx (que sí que té wasm): el test ha de veure el
# mateix que producció.
MSYS_NO_PATHCONV=1 docker run --rm --entrypoint cat "$NPM_IMAGE" /etc/nginx/mime.types \
  >"$WORK_DIR/mime.types" || fail "no puc llegir /etc/nginx/mime.types de $NPM_IMAGE"

# Paquet de prova, com el que deixa `expo export --platform web` al volum admin_dist.
ADMIN_DIR="$WORK_DIR/admin"
mkdir -p "$ADMIN_DIR/_expo/static/js/web" "$ADMIN_DIR/assets"
printf '<html>panell</html>' >"$ADMIN_DIR/index.html"
printf 'console.log("panell")' >"$ADMIN_DIR/_expo/static/js/web/entry.js"
# Capçalera mínima d'un mòdul WebAssembly (\0asm, versió 1).
printf '\000asm\001\000\000\000' >"$ADMIN_DIR/assets/wa-sqlite.wasm"

cat >"$WORK_DIR/nginx.conf" <<'EOF'
events {}
http {
    include /etc/nginx/npm-mime.types;
    default_type application/octet-stream;

    server {
        listen 8080;
        # NPM defineix aquestes variables per a cada proxy host (forward http://api:8000).
        set $forward_scheme http;
        set $server 127.0.0.1;
        set $port 9000;

        include /etc/nginx/perseida/static.conf;

        location / {
            proxy_pass $forward_scheme://$server:$port;
        }
    }

    # Upstream de prova en lloc de l'API.
    server {
        listen 9000;
        location / {
            default_type application/json;
            return 200 '{"from":"api"}';
        }
    }
}
EOF

docker rm -f "$NAME" >/dev/null 2>&1 || true
MSYS_NO_PATHCONV=1 docker run -d --name "$NAME" \
  -v "$(host_path "$WORK_DIR/nginx.conf"):/etc/nginx/nginx.conf:ro" \
  -v "$(host_path "$WORK_DIR/mime.types"):/etc/nginx/npm-mime.types:ro" \
  -v "$(host_path "$CONF_DIR"):/etc/nginx/perseida:ro" \
  -v "$(host_path "$ADMIN_DIR"):/admin:ro" \
  -p "127.0.0.1:$PORT:8080" \
  "$IMAGE" >/dev/null

ready=0
for _ in $(seq 1 30); do
  if [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/health" || true)" = "200" ]; then
    ready=1
    break
  fi
  sleep 0.5
done
[ "$ready" = 1 ] || fail "nginx no arrenca amb les confs versionades"

# `fetch <nom> <camí>`: desa capçaleres i cos, i escriu el codi HTTP.
fetch() {
  curl -s -D "$WORK_DIR/$1-headers" -o "$WORK_DIR/$1-body" -w '%{http_code}' "$BASE$2"
}
has_header() {
  grep -qi "^$2" "$WORK_DIR/$1-headers"
}
# Valor exacte d'una capçalera (has_header compara per prefix: «same-origin» ho seria també de
# «same-origin-allow-popups»).
header_value() {
  grep -i "^$2:" "$WORK_DIR/$1-headers" | head -n 1 | cut -d: -f2- | tr -d ' \r'
}

# 1 i 2. La pàgina del panell.
code="$(fetch index /admin/)"
[ "$code" = "200" ] || fail "/admin/ ha retornat $code (s'esperava 200)"
[ "$(header_value index cross-origin-opener-policy)" = "same-origin-allow-popups" ] \
  || fail "/admin/ no porta COOP same-origin-allow-popups (la finestra del login amb Google ha de poder tornar a l'opener, TG-849)"
has_header index 'cross-origin-embedder-policy: credentialless' \
  || fail "/admin/ no porta COEP credentialless"
csp="$(grep -i '^content-security-policy:' "$WORK_DIR/index-headers" | tr -d '\r')"
script_src="$(printf '%s' "$csp" | grep -o "script-src [^;]*")" || fail "la CSP de /admin/ no té script-src"
[ "$script_src" = "script-src 'self' 'wasm-unsafe-eval'" ] \
  || fail "script-src de /admin/ és «$script_src» (s'esperava «script-src 'self' 'wasm-unsafe-eval'»)"
worker_src="$(printf '%s' "$csp" | grep -o "worker-src [^;]*")" || fail "la CSP de /admin/ no té worker-src"
[ "$worker_src" = "worker-src 'self' blob:" ] \
  || fail "worker-src de /admin/ és «$worker_src» (s'esperava «worker-src 'self' blob:»)"
for directive in "default-src 'self'" "connect-src 'self'" "object-src 'none'" "frame-ancestors 'none'" \
  "frame-src https://www.youtube.com https://apod.nasa.gov"; do
  printf '%s' "$csp" | grep -qF "$directive" || fail "la CSP de /admin/ ha perdut «$directive»"
done
for header in 'x-content-type-options: nosniff' 'x-frame-options: DENY' 'referrer-policy: no-referrer' \
  'strict-transport-security: ' 'cache-control: no-cache'; do
  has_header index "$header" || fail "/admin/ ha perdut «$header»"
done

# 3. El mòdul WebAssembly.
code="$(fetch wasm /admin/assets/wa-sqlite.wasm)"
[ "$code" = "200" ] || fail "el .wasm ha retornat $code (s'esperava 200)"
has_header wasm 'content-type: application/wasm' \
  || fail "el .wasm no surt amb application/wasm: $(grep -i '^content-type' "$WORK_DIR/wasm-headers")"
cmp -s "$ADMIN_DIR/assets/wa-sqlite.wasm" "$WORK_DIR/wasm-body" || fail "el .wasm no és el del paquet"
[ "$(header_value wasm cross-origin-opener-policy)" = "same-origin-allow-popups" ] \
  || fail "el .wasm no porta COOP same-origin-allow-popups"
for header in 'cross-origin-embedder-policy: credentialless' \
  'x-content-type-options: nosniff' 'strict-transport-security: '; do
  has_header wasm "$header" || fail "el .wasm no porta «$header»"
done
code="$(fetch nowasm /admin/assets/no-hi-es.wasm)"
[ "$code" = "404" ] || fail "un .wasm que no hi és ha retornat $code (s'esperava 404)"

code="$(fetch js /admin/_expo/static/js/web/entry.js)"
[ "$code" = "200" ] || fail "el JS del paquet ha retornat $code"
has_header js 'content-type: application/javascript' || fail "el JS ja no surt amb application/javascript"

code="$(fetch route /admin/panel)"
[ "$code" = "200" ] || fail "/admin/panel ha retornat $code"
[ "$(cat "$WORK_DIR/route-body")" = "<html>panell</html>" ] || fail "/admin/panel no torna l'index.html"

# 4. El retorn del login amb Google (TG-849): la finestra emergent torna a /admin/oauth/callback i ha
# d'arribar a window.opener, així que aquesta ruta no pot enviar cap COOP. La resta de capçaleres es mantenen.
code="$(fetch callback /admin/oauth/callback)"
[ "$code" = "200" ] || fail "/admin/oauth/callback ha retornat $code"
[ "$(cat "$WORK_DIR/callback-body")" = "$(cat "$WORK_DIR/index-body")" ] \
  || fail "/admin/oauth/callback no torna l'index.html"
has_header callback 'cross-origin-opener-policy' && fail "/admin/oauth/callback porta COOP: el login amb Google no pot tornar a l'app"
for header in 'cross-origin-embedder-policy: credentialless' 'content-security-policy: ' \
  'x-content-type-options: nosniff' 'x-frame-options: DENY' 'referrer-policy: no-referrer' \
  'strict-transport-security: ' 'cache-control: no-cache'; do
  has_header callback "$header" || fail "/admin/oauth/callback ha perdut «$header»"
done

echo "OK: /admin/ amb COOP allow-popups (i cap COOP a /admin/oauth/callback) + COEP credentialless, CSP amb 'wasm-unsafe-eval' i worker-src 'self' blob:, i .wasm com a application/wasm"
