#!/bin/sh
# Instal·la la configuració avançada del proxy host (issue #819) a
# `/data/nginx/custom/server_proxy.conf`, que NPM inclou al final del `server` de cada proxy
# host. Substitueix la pestanya Advanced, que es desava a la base de dades d'NPM i s'havia
# d'enganxar a mà a cada canvi.
#
# El CD l'executa des de /opt/perseida, amb NPM en marxa i després d'instal·lar
# `http_top.conf` (la zona i els `map` que `rate-limit.conf` necessita):
#   sh install-npm-advanced.sh nginx-proxy-manager
#
# Uneix `security-headers.conf`, `static.conf`, `websocket.conf` i `rate-limit.conf` del
# directori, en aquest ordre, i dins del contenidor:
#   1. desa la versió que hi havia i hi posa la nova;
#   2. `nginx -t`: si la rebutja, torna a posar l'anterior (o cap, si no n'hi havia), no
#      recarrega i surt amb error, de manera que nginx continua servint el que tenia;
#   3. si l'accepta, `nginx -s reload`.
# Sobreescriu el fitxer sencer: tornar-lo a executar no duplica res.
#
# `NPM_EXEC` és l'ordre que executa una ordre al contenidor d'NPM en marxa (per defecte, el
# servei del Compose); el test `test-npm-advanced.sh` hi posa un `docker exec` equivalent.

set -eu

dir=${1:?ús: install-npm-advanced.sh <directori amb les confs>}
NPM_EXEC=${NPM_EXEC:-docker compose exec -T reverse-proxy}
FILES="security-headers.conf static.conf websocket.conf rate-limit.conf"

for f in $FILES; do
  [ -f "$dir/$f" ] || { echo "install-npm-advanced.sh: no existeix $dir/$f" >&2; exit 1; }
done

conf="$(mktemp)"
trap 'rm -f "$conf"' EXIT
{
  echo "# Generat per infra/scripts/install-npm-advanced.sh (issue #819): no l'editis aquí."
  for f in $FILES; do
    printf '\n# ---- %s ----\n' "$f"
    cat "$dir/$f"
  done
} >"$conf"

status=0
# shellcheck disable=SC2086  # NPM_EXEC és una ordre amb arguments
$NPM_EXEC sh -c '
  set -eu
  custom=/data/nginx/custom
  live=$custom/server_proxy.conf
  prev=$custom/.server_proxy.conf.prev
  mkdir -p "$custom"
  cat >"$custom/.server_proxy.conf.new"
  rm -f "$prev"
  if [ -f "$live" ]; then cp -p "$live" "$prev"; fi
  mv "$custom/.server_proxy.conf.new" "$live"
  if nginx -t 2>/tmp/server_proxy.err; then
    rm -f "$prev"
    nginx -s reload
    exit 0
  fi
  if [ -f "$prev" ]; then mv "$prev" "$live"; else rm -f "$live"; fi
  cat /tmp/server_proxy.err >&2
  exit 3
' <"$conf" || status=$?

case "$status" in
  0) echo "install-npm-advanced.sh: configuració avançada instal·lada i nginx recarregat" ;;
  3)
    cat >&2 <<'EOF'
install-npm-advanced.sh: nginx rebutja la configuració nova (l'error és a dalt). S'ha tornat a
posar l'anterior i nginx continua servint el que tenia.
Si l'error és un `location` duplicat, la pestanya Advanced del proxy host encara té els blocs
que ara instal·la el CD: buida-la a NPM (infra/README.md, «Proxy host») i torna a llançar el CD.
EOF
    exit 1
    ;;
  *) echo "install-npm-advanced.sh: no s'ha pogut instal·lar al contenidor d'NPM (codi $status)" >&2; exit 1 ;;
esac
