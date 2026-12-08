#!/bin/sh
# Desplega la imatge `perseida-api:<tag>` amb Docker Compose (TG-38).
#
# S'executa al servidor, a `/opt/perseida`, on el workflow `cd.yml` ha deixat
# `docker-compose.yml`, aquest script i el `.env`. Ús:
#
#     ./deploy.sh sha-a1b2c3d              desplega aquest tag
#     ./deploy.sh --rollback sha-a1b2c3d   torna a aquest tag (rollback manual)
#
# Si el desplegament no supera el healthcheck, primer comprova de què és culpa:
# arrenca l'última versió bona (la guarda a `.deployed-tag`) SENSE migracions i amb
# el mateix `.env`. Si respon, el fallo era del codi o de les migracions noves: hi
# torna i desfà les migracions d'Alembic fins a la seva revisió. Si tampoc respon,
# el fallo és de configuració o d'infraestructura: no es desfà res (les dades es
# conserven), l'API queda aturada i s'explica. Tampoc es desfà res si el `.env` té
# uns noms de variable diferents dels del darrer desplegament bo (`.deployed-env`):
# una variable nova que falta o és errònia fa fallar la versió nova però no la
# sonda, i s'ha de poder corregir sense perdre dades. Surt sempre amb error perquè
# el job quedi en vermell.
#
# Abans d'arrencar una versió nova es desa el seu tag a `.attempted-tag`: la seva
# imatge és la que aplica les migracions noves, així que és l'origen del downgrade
# d'un `--rollback` posterior (si no, la imatge anterior no coneixeria les
# revisions noves). S'esborra quan un desplegament o un rollback acaben bé.
#
# Còpia de seguretat (TG-386): abans d'arrencar la imatge nova (que és qui migra) es
# crida `backup-db.sh --if-pending <head> <git-sha>` (`--always` si no es sap el head),
# i abans de qualsevol `alembic downgrade` (rollback manual o automàtic),
# `backup-db.sh --always <git-sha>`. Si la còpia falla no s'arrenca la imatge nova ni
# es desfà res: l'API queda com estava (al rollback automàtic ja estava aturada) i el script surt
# amb error. Del `.env` només es llegeixen `BACKUP_DIR` i `BACKUP_KEEP` (la resta són
# secrets i no es carreguen); si no hi són, `backup-db.sh` usa els seus valors per defecte.
#
# `API_IMAGE_TAG` a l'entorn té prioritat sobre el del `.env`, així el tag només
# viu en aquesta execució. `HEALTH_TIMEOUT` (segons, 120 per defecte) és l'espera
# màxima perquè l'API respongui bé al healthcheck; `PROBE_TIMEOUT` (60), la de la
# sonda de la versió anterior.
set -eu

HEALTH_TIMEOUT=${HEALTH_TIMEOUT:-120}
PROBE_TIMEOUT=${PROBE_TIMEOUT:-60}
STATE_FILE=.deployed-tag
ENV_NAMES_FILE=.deployed-env
ATTEMPT_FILE=.attempted-tag
PROBE_NAME=perseida-probe

# Si es talla la connexió SSH (job cancel·lat, xarxa) el desplegament no s'ha de
# quedar a mig fer, amb l'API aturada o `.deployed-tag` desactualitzat: SIGHUP i
# SIGPIPE s'ignoren.
trap '' HUP PIPE

# Els missatges mai fan fallar el script: si es talla la connexió, un `echo` a un
# pipe trencat tornaria error (i `set -e` aturaria el desplegament a mig fer).
say() { printf '%s\n' "$*" || true; }
warn() { printf '%s\n' "$*" >&2 || true; }

# Zero si `/api/health` respon 200 amb `status: ok`. Es consulta des de dins del
# contenidor: el servidor no exposa aquest port a fora.
HEALTH_PY="
import json, sys, urllib.request
try:
    body = json.load(urllib.request.urlopen('http://localhost:8000/api/health', timeout=5))
except Exception:
    sys.exit(1)
sys.exit(0 if body.get('status') == 'ok' else 1)
"

api_healthy() {
  docker compose exec -T api python3 -c "$HEALTH_PY" >/dev/null 2>&1
}

probe_healthy() {
  docker exec "$PROBE_NAME" python3 -c "$HEALTH_PY" >/dev/null 2>&1
}

# Espera fins a `$1` segons que la comanda següent (`$2...`) tingui èxit.
wait_for() {
  limit=$1
  shift
  deadline=$(( $(date +%s) + limit ))
  until "$@"; do
    if [ "$(date +%s)" -ge "$deadline" ]; then
      return 1
    fi
    sleep 3
  done
}

wait_healthy() {
  wait_for "$HEALTH_TIMEOUT" api_healthy
}

# Referència completa de la imatge de l'API per a un tag, tal com la defineix el Compose.
image_of() {
  API_IMAGE_TAG=$1 docker compose config --images | grep '/perseida-api:'
}

# Revisió d'Alembic (head) que porta la imatge d'un tag; buit si no es pot saber.
head_of() {
  docker run --rm --entrypoint alembic "$(image_of "$1")" heads | grep '(head)' | awk 'NR==1 {print $1}'
}

# Arrenca la imatge de `$1` SENSE migracions (només uvicorn) amb el mateix `.env`,
# en un contenidor temporal (`perseida-probe`), i diu si respon al healthcheck. No
# executa migracions; el procés sí obre connexions, per això es desactiva el
# planificador (no ha d'executar feines amb codi antic). Retorna:
#   0  respon: el fallo del desplegament és del codi o de les migracions noves
#   1  no respon: el fallo és de configuració o d'infraestructura
#   2  no s'ha pogut crear la sonda (imatge absent i pull fallit, error de Docker)
probe_previous() {
  docker rm -f "$PROBE_NAME" >/dev/null 2>&1 || true
  # La imatge anterior pot no ser al servidor (p. ex. després d'un `docker image prune`).
  API_IMAGE_TAG=$1 docker compose pull --policy missing api >/dev/null 2>&1 || return 2
  API_IMAGE_TAG=$1 docker compose run -d --no-deps --name "$PROBE_NAME" -e SCHEDULER_ENABLED=false -e RUN_MIGRATIONS=false api \
    uvicorn app.main:app --host 0.0.0.0 --port 8000 >/dev/null 2>&1 || return 2
  deadline=$(( $(date +%s) + PROBE_TIMEOUT ))
  result=1
  while :; do
    if probe_healthy; then
      result=0
      break
    fi
    # Si el contenidor ja ha sortit (error d'importació o de configuració) no cal esperar.
    [ "$(docker inspect -f '{{.State.Running}}' "$PROBE_NAME" 2>/dev/null)" = true ] || break
    [ "$(date +%s)" -lt "$deadline" ] || break
    sleep 2
  done
  docker rm -f "$PROBE_NAME" >/dev/null 2>&1 || true
  return "$result"
}

# Nota: aquesta funció i `probe_previous` es criden en context `if`/`||`, on `set -e`
# no actua dins del cos; per això cada ordre que pot fallar ho gestiona explícitament.
#
# Torna de `$1` (el tag que corre ara) a `$2`: atura l'API, desfà les migracions
# amb la imatge de `$1` (és la que té les migracions noves) fins a la revisió de
# `$2`, i arrenca `$2`. Si el downgrade falla, arrenca igualment `$2` i ho avisa.
rollback_to() {
  from=$1
  to=$2
  rev=$(head_of "$to") || rev=""
  if [ -z "$rev" ]; then
    warn "No es pot saber la revisió d'Alembic de $to: no es desfan les migracions."
  fi
  # Còpia abans d'aturar l'API i de desfer migracions (n'esborra dades). Si falla, no es
  # desfà res i l'API no s'ha tocat (al rollback automàtic ja estava aturada).
  if [ -n "$rev" ] && ! ./backup-db.sh --always "${from#sha-}"; then
    rollback_error=backup
    warn "ERROR: no s'ha pogut fer la còpia de seguretat de la base de dades abans del downgrade: no es desfan les migracions i l'API no es toca (queda com estava)."
    return 1
  fi
  docker compose stop api
  if [ -n "$rev" ] && ! API_IMAGE_TAG=$from docker compose run --rm -T --no-deps api alembic downgrade "$rev"; then
    warn "ATENCIÓ: el downgrade a $rev ha fallat; l'esquema pot no coincidir amb $to."
  fi
  API_IMAGE_TAG=$to docker compose up -d --remove-orphans && wait_healthy
}

# Carrega del `.env` NOMÉS `BACKUP_DIR` i `BACKUP_KEEP` (sense fer `source` del fitxer,
# que té secrets) i els exporta si hi són i no són buits. `render_env.py` escriu els
# valors entre cometes simples; es treuen. Sense `.env` no passa res.
load_backup_env() {
  [ -f .env ] || return 0
  quote="'"
  for name in BACKUP_DIR BACKUP_KEEP; do
    value=$(grep -E "^$name=" .env | tail -n 1 | cut -d= -f2-) || value=""
    value=${value#"$quote"}
    value=${value%"$quote"}
    if [ -n "$value" ]; then
      export "$name=$value"
    fi
  done
}

# Noms (no valors) de les variables del `.env`, ordenats.
env_names() {
  grep -oE '^[A-Z][A-Z0-9_]*=' .env | sort -u
}

# Un error en escriure l'estat (disc ple) no ha de fer fallar un desplegament sa.
mark_deployed() {
  printf '%s\n' "$1" > "$STATE_FILE" ||
    warn "AVÍS: no s'ha pogut escriure $STATE_FILE; un rollback posterior pot partir d'una versió incorrecta."
  rm -f "$ATTEMPT_FILE"
  env_names > "$ENV_NAMES_FILE" ||
    warn "AVÍS: no s'ha pogut escriure $ENV_NAMES_FILE; el pròxim desplegament fallit no desfarà migracions."
}

# Zero si el `.env` té els mateixos noms de variable que al darrer desplegament
# bo. Si no es poden comparar (fitxer absent, p. ex. abans d'aquesta comprovació)
# es considera que han canviat: és el cas segur, el que no esborra dades.
env_names_unchanged() {
  [ -f "$ENV_NAMES_FILE" ] && [ "$(env_names)" = "$(cat "$ENV_NAMES_FILE")" ]
}

cd "$(dirname "$0")"

# Defensa en profunditat per als desplegaments manuals: no interpretem el .env
# com a codi shell i rebutgem qualsevol valor que no sigui explícitament fals.
e2e_disabled() {
  value=$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d "'\"[:space:]")
  case "$value" in ''|false|0|no|off) return 0 ;; *) return 1 ;; esac
}
if ! e2e_disabled "${E2E_LOGIN_ENABLED:-}"; then
  warn "ERROR: E2E_LOGIN_ENABLED no es pot activar a producció."
  exit 1
fi
if [ -f .env ]; then
  while IFS= read -r line; do
    line=$(printf '%s' "$line" | sed -E 's/^[[:space:]]*(export[[:space:]]+)?//; s/[[:space:]]*=/=/')
    case "$line" in
      E2E_LOGIN_ENABLED=*)
        if ! e2e_disabled "${line#*=}"; then
          warn "ERROR: E2E_LOGIN_ENABLED no es pot activar a producció."
          exit 1
        fi
        ;;
    esac
  done < .env
fi
load_backup_env
rollback_error=""

# Un sol desplegament o rollback alhora: el CD ja serialitza els seus runs
# (`concurrency`), però un `--rollback` manual per SSH podria coincidir amb un.
if command -v flock >/dev/null 2>&1; then
  exec 9>.deploy.lock
  flock -n 9 || { warn "Ja hi ha un desplegament o un rollback en curs (.deploy.lock)."; exit 1; }
else
  warn "AVÍS: no hi ha 'flock' al servidor; no es pot evitar un desplegament concurrent."
fi

previous=""
if [ -f "$STATE_FILE" ]; then
  previous=$(cat "$STATE_FILE")
fi

# --- Rollback manual -------------------------------------------------------
if [ "${1:-}" = "--rollback" ]; then
  [ "$#" -eq 2 ] || { warn "Ús: $0 --rollback <tag-de-la-imatge>"; exit 2; }
  target=$2
  # La imatge que ha migrat l'esquema: la de l'últim intent que no ha acabat bé, si n'hi ha.
  from=$previous
  if [ -s "$ATTEMPT_FILE" ]; then
    from=$(cat "$ATTEMPT_FILE")
  fi
  [ -n "$from" ] || { warn "No consta cap versió desplegada ($STATE_FILE) ni intent ($ATTEMPT_FILE): no es pot desfer res."; exit 1; }
  export API_IMAGE_TAG="$from"
  docker compose pull --policy missing api
  API_IMAGE_TAG=$target docker compose pull --policy missing api
  if rollback_to "$from" "$target"; then
    mark_deployed "$target"
    say "Rollback fet: $from -> $target."
    exit 0
  fi
  if [ "$rollback_error" = backup ]; then
    warn "El rollback a $target no s'ha fet: ha fallat la còpia de seguretat prèvia (no s'ha desfet res)."
  else
    warn "El rollback a $target no ha superat el healthcheck."
  fi
  exit 1
fi

# --- Desplegament ----------------------------------------------------------
[ "$#" -eq 1 ] || { warn "Ús: $0 <tag> | --rollback <tag>"; exit 2; }
tag=$1

export API_IMAGE_TAG="$tag"
# Els tags per git-sha són immutables: només es baixa la imatge si falta. Si el
# pull falla no s'ha tocat res i el desplegament s'atura aquí.
docker compose pull --policy missing api

# Còpia de la base de dades abans que la imatge nova migri. Si falla, no s'arrenca res.
head=$(head_of "$tag") || head=""
sha=${tag#sha-}
if [ -n "$head" ]; then
  backup_ok=0
  ./backup-db.sh --if-pending "$head" "$sha" || backup_ok=$?
else
  backup_ok=0
  ./backup-db.sh --always "$sha" || backup_ok=$?
fi
if [ "$backup_ok" -ne 0 ]; then
  warn "ERROR: ha fallat la còpia de seguretat de la base de dades: no es desplega $tag i l'API queda com estava."
  exit 1
fi

# L'entrypoint de la imatge nova migra en arrencar: des d'aquí l'esquema pot ser més nou que `previous`.
printf '%s\n' "$tag" > "$ATTEMPT_FILE" ||
  warn "AVÍS: no s'ha pogut escriure $ATTEMPT_FILE; un --rollback posterior podria no trobar la revisió."

if docker compose up -d --remove-orphans && wait_healthy; then
  mark_deployed "$tag"
  say "Desplegat $tag: l'API respon correctament al healthcheck."
  exit 0
fi

# No es mostren els logs dels contenidors: els del workflow són públics.
warn "L'API no ha superat el healthcheck ($tag)."
if [ -z "$previous" ] || [ "$previous" = "$tag" ]; then
  warn "No hi ha una versió anterior a què tornar: rollback no possible."
  exit 1
fi

docker compose stop api
warn "Comprovant si $previous arrenca amb la mateixa configuració (sense migracions)..."
probe=0
probe_previous "$previous" || probe=$?
if [ "$probe" -eq 1 ]; then
  warn "$previous tampoc arrenca amb la mateixa configuració: el fallo és de configuració o d'infraestructura, no del codi de $tag."
  warn "NO es desfan les migracions (les dades es conserven) i l'API queda aturada. Corregeix el secret o la variable de GitHub i torna a executar el CD."
  warn "L'esquema pot ser més nou que $previous. Per tornar-hi desfent les migracions de $tag (n'esborra les dades): \`./deploy.sh --rollback $previous\`."
  exit 1
elif [ "$probe" -ne 0 ]; then
  warn "No s'ha pogut crear la sonda amb $previous (imatge absent i pull fallit, o error de Docker): no es pot saber la causa."
  warn "NO es desfan les migracions i l'API queda aturada. Comprova-ho al servidor (\`docker images\`, \`docker compose ps\`)."
  warn "Si cal tornar a $previous desfent les migracions de $tag (n'esborra les dades): \`./deploy.sh --rollback $previous\`."
  exit 1
fi

if ! env_names_unchanged; then
  warn "$previous arrenca bé, però els noms de variable del .env han canviat des del darrer desplegament bo: la causa pot ser una variable nova que falta o és errònia."
  warn "NO es desfan les migracions (les dades es conserven) i l'API queda aturada. Revisa els secrets i les variables de GitHub i torna a executar el CD."
  warn "Si en lloc d'això cal tornar a $previous desfent les migracions de $tag (n'esborra les dades): \`./deploy.sh --rollback $previous\`."
  exit 1
fi

warn "$previous arrenca bé: el fallo és del codi o de les migracions de $tag. Rollback automàtic a $previous..."
if rollback_to "$tag" "$previous"; then
  warn "Rollback fet: l'API torna a respondre amb $previous. El desplegament de $tag ha fallat."
elif [ "$rollback_error" = backup ]; then
  warn "EL ROLLBACK AUTOMÀTIC A $previous NO S'HA FET: ha fallat la còpia de seguretat prèvia; cal intervenir al servidor."
else
  warn "EL ROLLBACK A $previous TAMPOC HA SUPERAT EL HEALTHCHECK: cal intervenir al servidor."
fi
exit 1
