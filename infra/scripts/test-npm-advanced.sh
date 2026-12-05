#!/usr/bin/env bash
# La configuració avançada del proxy host (issue #819): el CD la desplega a
# `/data/nginx/custom/server_proxy.conf`, que NPM inclou dins del `server` de cada proxy host,
# en lloc d'enganxar-la a mà a la pestanya Advanced.
#
# Comprova, amb la imatge real d'NPM i `install-npm-advanced.sh`:
#   1. Transició: si la pestanya Advanced encara té els blocs, la configuració nova
#      duplicaria els `location`. La instal·lació falla, explica què cal fer i no toca res:
#      no queda cap `server_proxy.conf` i nginx continua servint el que tenia.
#   2. Amb la pestanya Advanced buida, s'instal·la i nginx la serveix (recàrrega feta).
#   3. Tornar-la a instal·lar no duplica res.
#   4. Una configuració que nginx rebutja no s'aplica: es restaura l'anterior i nginx
#      continua servint-la.
#
# Ús: bash infra/scripts/test-npm-advanced.sh   (cal Docker; la CI l'executa al job `proxy`)

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
COMPOSE="$ROOT_DIR/infra/docker-compose.yml"
NPM_DIR="$ROOT_DIR/infra/nginx-proxy-manager"
INSTALL="$ROOT_DIR/infra/scripts/install-npm-advanced.sh"
NAME="perseida-npm-advanced-test"
STARTUP_TIMEOUT="${NPM_STARTUP_TIMEOUT:-180}"
HOST_CONF=/data/nginx/proxy_host/1.conf
LIVE=/data/nginx/custom/server_proxy.conf

host_path() {
  if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else printf '%s' "$1"; fi
}
WORK_DIR="$(mktemp -d)"
cleanup() {
  docker rm -fv "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  docker logs "$NAME" 2>&1 | tail -30 >&2 || true
  exit 1
}

npm_sh() { MSYS_NO_PATHCONV=1 docker exec -i "$NAME" sh -c "$1"; }

IMAGE="$(env POSTGRES_PASSWORD=test docker compose -f "$COMPOSE" config --format json \
  | python3 -c 'import json, sys; print(json.load(sys.stdin)["services"]["reverse-proxy"]["image"])')"

# NPM amb la zona i els `map` d'`http_top.conf`, que `rate-limit.conf` necessita.
cp "$NPM_DIR/http_top.conf" "$WORK_DIR/http_top.conf"
MSYS_NO_PATHCONV=1 docker run -d --name "$NAME" -v /data -v /etc/letsencrypt \
  -v "$(host_path "$WORK_DIR/http_top.conf"):/data/nginx/custom/http_top.conf" "$IMAGE" >/dev/null
waited=0
until MSYS_NO_PATHCONV=1 docker exec "$NAME" /usr/bin/check-health >/dev/null 2>&1 \
  && docker exec "$NAME" nginx -t >/dev/null 2>&1; do
  [ "$waited" -lt "$STARTUP_TIMEOUT" ] || fail "NPM no ha arrencat en ${STARTUP_TIMEOUT} s"
  sleep 3
  waited=$((waited + 3))
done

# Un proxy host com el que genera NPM (`/app/templates/proxy_host.conf`): primer el contingut
# de la pestanya Advanced (`$1`), després el `location /` per defecte i, al final, l'include
# de `server_proxy.conf`.
proxy_host() {
  { cat <<'EOF'
server {
  set $forward_scheme http;
  set $server         "127.0.0.1";
  set $port           3000;
  listen 8080;
  server_name perseida.test;
EOF
    cat "$1"
    cat <<'EOF'
  location / {
    return 200 "app\n";
  }
  include /data/nginx/custom/server_proxy[.]conf;
}
EOF
  } | npm_sh "mkdir -p /data/nginx/proxy_host && cat > $HOST_CONF && nginx -t && nginx -s reload" \
    >/dev/null 2>&1 || fail "nginx no accepta el proxy host de prova"
}

# El codi HTTP de `GET /admin` al proxy host: 301 si hi ha `static.conf` (`location = /admin`),
# 200 si només hi ha el `location /` per defecte.
admin_code() {
  local code
  for _ in 1 2 3 4 5; do
    code="$(npm_sh "curl -s -o /dev/null -w '%{http_code}' -H 'Host: perseida.test' http://127.0.0.1:8080/admin" || true)"
    [ -n "$code" ] && [ "$code" != 000 ] && { printf '%s' "$code"; return; }
    sleep 1
  done
  printf '%s' "${code:-000}"
}

install() {
  NPM_EXEC="docker exec -i $NAME" MSYS_NO_PATHCONV=1 sh "$INSTALL" "$1"
}

ADVANCED="$WORK_DIR/advanced.conf"
for f in security-headers static websocket rate-limit; do cat "$NPM_DIR/$f.conf"; echo; done >"$ADVANCED"
EMPTY="$WORK_DIR/empty.conf"
: >"$EMPTY"

# 1. Transició: la pestanya Advanced encara té els blocs (com ara a producció).
proxy_host "$ADVANCED"
[ "$(admin_code)" = 301 ] || fail "el proxy host de prova no serveix la configuració de la pestanya Advanced"
if out="$(install "$NPM_DIR" 2>&1)"; then
  fail "install-npm-advanced.sh accepta una configuració que duplica la de la pestanya Advanced"
fi
grep -q "Advanced" <<<"$out" || fail "l'error no diu que cal buidar la pestanya Advanced: $out"
if npm_sh "test -e $LIVE"; then fail "ha quedat un server_proxy.conf després d'una instal·lació fallida"; fi
npm_sh "nginx -t" >/dev/null 2>&1 || fail "nginx -t falla després d'una instal·lació fallida"
[ "$(admin_code)" = 301 ] || fail "nginx ha deixat de servir la configuració que tenia"

# 2. Amb la pestanya Advanced buida, la configuració arriba per server_proxy.conf.
proxy_host "$EMPTY"
[ "$(admin_code)" = 200 ] || fail "sense la pestanya Advanced, /admin hauria de ser el location per defecte"
install "$NPM_DIR" >/dev/null 2>&1 || fail "install-npm-advanced.sh falla amb la pestanya Advanced buida"
[ "$(admin_code)" = 301 ] || fail "nginx no serveix la configuració instal·lada (no s'ha recarregat?)"
grep -q "zone=events_per_ip burst" <<<"$(npm_sh "nginx -T 2>/dev/null")" \
  || fail "nginx no aplica el límit de rate-limit.conf"

# 3. Tornar-la a instal·lar no la duplica.
install "$NPM_DIR" >/dev/null 2>&1 || fail "la segona instal·lació falla"
count="$(npm_sh "nginx -T 2>/dev/null" | grep -c 'location ^~ /api/events {' || true)"
[ "$count" = 1 ] || fail "després de dues instal·lacions hi ha $count location ^~ /api/events"

# 4. Una configuració que nginx rebutja no s'aplica i es conserva l'anterior.
BROKEN="$WORK_DIR/broken"
mkdir -p "$BROKEN"
cp "$NPM_DIR"/security-headers.conf "$NPM_DIR"/static.conf "$NPM_DIR"/websocket.conf "$BROKEN/"
{ cat "$NPM_DIR/rate-limit.conf"; echo 'location /trencat {'; } >"$BROKEN/rate-limit.conf"
npm_sh "cat $LIVE" >"$WORK_DIR/before.conf"
if install "$BROKEN" >/dev/null 2>&1; then
  fail "install-npm-advanced.sh accepta una configuració que nginx rebutja"
fi
npm_sh "cat $LIVE" | cmp -s - "$WORK_DIR/before.conf" \
  || fail "després d'una instal·lació fallida, server_proxy.conf no és l'anterior"
npm_sh "nginx -t" >/dev/null 2>&1 || fail "nginx -t falla després de restaurar l'anterior"
[ "$(admin_code)" = 301 ] || fail "nginx ha deixat de servir la configuració anterior"

printf 'OK: el CD instal·la la configuració avançada a server_proxy.conf, sense duplicar-la, i no aplica la que nginx rebutja ni la que xoca amb la pestanya Advanced\n'
