#!/usr/bin/env bash
# Test de la imatge del servei `moderation` (TG-101, tasca #512).
#
# El context de build és `infra/moderation`. El Dockerfile té, entre d'altres, les etapes:
#   - `download`: baixa els pesos, per revisió fixada (sense comprovar-los).
#   - `runtime`: el servei sense pesos. És l'única que construeix la CI, perquè el criteri 9
#     de la US prohibeix baixar models a la CI.
#   - `model` (l'última, la que surt per defecte): `runtime` + pesos amb el SHA-256 comprovat.
#
# Per defecte (sense pesos) comprova:
#   1. El Dockerfile (sense comptar comentaris) fixa versions i revisions: imatges per digest,
#      llama.cpp, pesos i SHA-256; i els pesos només arriben a `model` passant per `verify`.
#   2. La imatge no s'executa com a root (UID 1001), té les variables d'entorn, CMD en forma
#      exec al port 8000 i cap HEALTHCHECK.
#   3. `llama-server` s'executa, hi ha les biblioteques de CPU de ggml i les dependències de producció s'importen, sense xarxa.
#   4. No hi ha dependències de desenvolupament, ni tests, ni fitxers de pesos.
#   5. Sense pesos, el servei acaba amb codi 1 i el log "model startup failed".
#
# Amb `--full` (local; la primera vegada baixa els pesos) construeix la imatge completa i,
# amb `--network none`, comprova:
#   6. Un SHA-256 que no coincideix trenca el build, sense tornar a baixar els pesos: es
#      repeteix el build amb un `--build-arg` erroni i l'etapa `download` ha de sortir de la
#      memòria cau (per això la comprovació va en una etapa o capa posterior a la baixada).
#   7. `/health` respon 200 i `/evaluate/text` i `/evaluate/image` compleixen el contracte
#      (només la forma: no s'afirma cap veredicte).
#   8. `docker stop`, amb els models carregats i també durant la càrrega, acaba sense SIGKILL.
#      Codi de sortida admès: 0 (apagada ordenada; com a PID 1, el SIGTERM que uvicorn torna
#      a llançar no fa res) o 143 (el mateix amb un init al davant). 137 vol dir SIGKILL, i
#      qualsevol altre, que l'apagada ha fallat.
#   9. Imprimeix els temps i la mida de la imatge (informatius).
#
# Ús: bash infra/scripts/test-moderation-image.sh [--full]   (cal Docker amb buildx)

set -euo pipefail

FULL=0
case "${1:-}" in
  "") ;;
  --full) FULL=1 ;;
  *) printf 'Ús: %s [--full]\n' "$0" >&2; exit 2 ;;
esac

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTEXT="$ROOT_DIR/infra/moderation"
DOCKERFILE="$CONTEXT/Dockerfile"
RUNTIME_IMAGE="perseida-moderation-test:runtime"
MODEL_IMAGE="perseida-moderation-test:model"
NAME="perseida-moderation-test-$$"

BUILD_TIMEOUT=3600
RUN_TIMEOUT=180
READY_TIMEOUT=300
STOP_GRACE=30   # `docker stop -t`: passat aquest temps, Docker envia SIGKILL.
STOP_MAX=20     # El que admet el test.
SHA_ARGS=(TEXT_MODEL_SHA256 IMAGE_MODEL_SHA256 IMAGE_CONFIG_SHA256 IMAGE_PREPROCESSOR_SHA256)

# Git Bash a Windows: MSYS no ha de reescriure els camins del contenidor.
export MSYS_NO_PATHCONV=1
export DOCKER_BUILDKIT=1

WORK_DIR="$(mktemp -d)"

cleanup() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

fail() {
  printf 'FAIL: %s\n' "$*" >&2
  if docker container inspect "$NAME" >/dev/null 2>&1; then docker logs "$NAME" 2>&1 | tail -20 >&2 || true; fi
  exit 1
}

ok() { printf 'OK: %s\n' "$*"; }

now_ms() { date +%s%3N; }

# Build amb el límit de temps: `build <args de docker build>`.
build() {
  local context="$CONTEXT"
  if command -v cygpath >/dev/null 2>&1; then context="$(cygpath -m "$CONTEXT")"; fi
  timeout "$BUILD_TIMEOUT" docker build "$@" "$context"
}

# `in_image <imatge> <usuari> <ordre sh>`: contenidor d'un sol ús i sense xarxa.
in_image() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  timeout "$RUN_TIMEOUT" docker run --rm --name "$NAME" --network none --user "$2" \
    --entrypoint /bin/sh "$1" -c "$3"
}

# ── 1. El Dockerfile ─────────────────────────────────────────────────────────

[ -f "$DOCKERFILE" ] || fail "falta infra/moderation/Dockerfile"

# Sense BuildKit, el builder antic construeix també les etapes que `--target` no necessita,
# i podria baixar els pesos a la CI.
docker buildx version >/dev/null 2>&1 || fail "cal Docker amb buildx (BuildKit)"

# Línies lògiques: sense comentaris i amb les continuacions unides. Així cap comprovació
# no es compleix amb un comentari.
LOGICAL="$WORK_DIR/Dockerfile.logical"
awk '
  /^[ \t]*#/ { next }
  { sub(/\r$/, ""); if (sub(/\\[ \t]*$/, "")) { buf = buf $0; next } print buf $0; buf = "" }
' "$DOCKERFILE" | sed -E 's/[[:space:]]+/ /g; s/^ //; s/ $//' >"$LOGICAL"

# `stage_lines <etapa>`: les línies lògiques d'una etapa.
stage_lines() {
  awk -v want="$1" '
    toupper($1) == "FROM" { stage = (tolower($(NF - 1)) == "as") ? tolower($NF) : "" }
    stage == want { print }
  ' "$LOGICAL"
}

grep -Eq '^FROM python:3\.14\.9-slim@sha256:[0-9a-f]{64}( |$)' "$LOGICAL" \
  || fail "la base no és python:3.14.9-slim fixada per digest"
for stage in download verify runtime model; do
  grep -Eiq "^FROM .+ AS $stage\$" "$LOGICAL" || fail "falta l'etapa '$stage'"
done
grep -Ei '^FROM ' "$LOGICAL" | tail -1 | grep -Eiq ' AS model$' \
  || fail "l'última etapa (la per defecte) ha de ser 'model'"

# Referències a imatges (FROM, COPY/ADD --from i RUN --mount=from=): les externes van
# fixades per digest, `download` només la fa servir `verify` i `verify` només `model`
# (si no, els pesos es podrien baixar a la CI o saltar-se la comprovació).
refs_error="$(awk '
  function check(ref,   low, at) {
    low = tolower(ref)
    if (low == "download" || low == "verify") {
      if (!((low == "download" && stage == "verify") || (low == "verify" && stage == "model")))
        print "l\047etapa \047" stage "\047 no pot fer servir \047" low "\047"
      return
    }
    if (low in defined || low == "scratch") return
    at = index(low, "@sha256:")
    if (at && length(substr(low, at + 8)) == 64 && substr(low, at + 8) !~ /[^0-9a-f]/) return
    print "referència externa sense digest (o per índex d\047etapa): " ref
  }
  {
    op = toupper($1)
    if (op == "FROM") {
      i = 2
      while ($i ~ /^--/) i++
      previous = stage
      stage = (tolower($(i + 1)) == "as") ? tolower($(i + 2)) : ""
      check($i)
      if (stage != "") defined[stage] = 1
    } else if (op == "COPY" || op == "ADD" || op == "RUN") {
      for (i = 2; i <= NF && $i ~ /^--/; i++) {
        if ($i ~ /^--from=/) check(substr($i, 8))
        else if ($i ~ /^--mount=/ && match($i, /[=,]from=[^,]+/))
          check(substr($i, RSTART + 6, RLENGTH - 6))
      }
    }
  }
' "$LOGICAL")"
[ -z "$refs_error" ] || fail "$refs_error"

stage_lines model | grep -Eq '^COPY (--[^ ]+ )*--from=verify ' \
  || fail "l'etapa 'model' no copia els pesos de 'verify' (COPY --from=verify)"

grep -Eq '^ARG LLAMA_CPP_REVISION=e5cd6e34[0-9a-f]{32}$' "$LOGICAL" \
  || fail "llama.cpp no està fixat amb ARG LLAMA_CPP_REVISION=e5cd6e34... (40 hexadecimals)"
grep -Eq '^RUN .*cmake .*-DGGML_NATIVE=OFF( |$)' "$LOGICAL" \
  || fail "llama-server s'ha de compilar sense optimitzacions de la màquina (GGML_NATIVE=OFF)"
for arg in TEXT_MODEL_REVISION IMAGE_MODEL_REVISION; do
  grep -Eq "^ARG $arg=[0-9a-f]{40}\$" "$LOGICAL" \
    || fail "falta ARG $arg amb una revisió completa (40 hexadecimals)"
done
checksum_run="$(stage_lines verify | grep -E '^RUN .*sha256sum --strict --check( |$)' || true)"
[ -n "$checksum_run" ] || fail "l'etapa 'verify' no fa 'sha256sum --strict --check'"
for arg in "${SHA_ARGS[@]}"; do
  grep -Eq "^ARG $arg=[0-9a-f]{64}\$" "$LOGICAL" || fail "falta ARG $arg amb un SHA-256"
  grep -Eq "\\\$(\\{$arg\\}|$arg([^A-Za-z0-9_]|\$))" <<<"$checksum_run" \
    || fail "$arg no es fa servir a la comprovació 'sha256sum --strict --check'"
done
ok "el Dockerfile fixa versions, revisions i SHA-256"

# ── Comprovacions comunes de les dues imatges ────────────────────────────────

check_config() {
  local image="$1" user cmd health
  user="$(docker image inspect "$image" --format '{{.Config.User}}')"
  case "$user" in
    "" | root | 0 | 0:* | root:*) fail "$image té com a usuari '$user' (root)" ;;
  esac
  [ "$(in_image "$image" "$user" 'id -u')" = "1001" ] || fail "$image no s'executa amb UID 1001"

  cmd="$(docker image inspect "$image" --format '{{json .Config.Entrypoint}} {{json .Config.Cmd}}')"
  case "$cmd" in
    *'/bin/sh","-c'*) fail "CMD/ENTRYPOINT no són en forma exec: $cmd" ;;
  esac
  cmd="$(printf '%s' "$cmd" | tr '[]",=' '     ' | tr -s ' ')"
  for part in '--factory' 'app.main:create_app' '--host 0.0.0.0' '--port 8000'; do
    case "$cmd" in
      *"$part"*) ;;
      *) fail "CMD no conté '$part': $cmd" ;;
    esac
  done

  health="$(docker image inspect "$image" --format '{{json .Config.Healthcheck}}')"
  [ "$health" = "null" ] || fail "$image porta un HEALTHCHECK: $health"
  ok "$image: UID 1001, CMD en forma exec al port 8000 i sense HEALTHCHECK"
}

check_contents() {
  local image="$1"
  # shellcheck disable=SC2016  # Les variables s'expandeixen dins del contenidor.
  in_image "$image" 1001 '
    for v in MODERATION_LLAMA_SERVER_BIN MODERATION_TEXT_MODEL_PATH MODERATION_IMAGE_MODEL_DIR; do
      eval "[ -n \"\${$v:-}\" ]" || { echo "falta la variable $v"; exit 1; }
    done
    [ "${HF_HUB_OFFLINE:-}" = 1 ] || { echo "falta HF_HUB_OFFLINE=1"; exit 1; }
    [ "${TRANSFORMERS_OFFLINE:-}" = 1 ] || { echo "falta TRANSFORMERS_OFFLINE=1"; exit 1; }
    [ -x "$MODERATION_LLAMA_SERVER_BIN" ] || { echo "llama-server no és executable"; exit 1; }
    "$MODERATION_LLAMA_SERVER_BIN" --version
  ' || fail "$image: variables d'entorn o llama-server (sense xarxa)"
  ok "$image: variables d'entorn i llama-server --version"

  # `--version` passa sense elles, però sense una variant de CPU no es pot carregar cap
  # model: la de les màquines amb AVX2 i la genèrica.
  in_image "$image" 1001 '
    for lib in /opt/llama/libggml-cpu-haswell.so /opt/llama/libggml-cpu-x64.so; do
      [ -f "$lib" ] || { echo "falta $lib"; exit 1; }
    done
  ' || fail "$image: falten biblioteques de CPU de ggml"
  ok "$image: biblioteques de CPU de ggml (haswell i x64)"

  in_image "$image" 1001 'python - <<"EOF"
import sys

import fastapi, httpx, PIL, pydantic, torch, uvicorn
from transformers import AutoImageProcessor, AutoModelForImageClassification

import app.image_classifier, app.llama_server, app.main, app.text_classifier

assert sys.version_info[:3] == (3, 14, 9), sys.version
assert torch.__version__ == "2.15.0+cpu", torch.__version__
EOF' || fail "$image: les dependències de producció no s'importen"
  ok "$image: les dependències de producció s'importen"

  in_image "$image" 1001 'python - <<"EOF"
from importlib.metadata import PackageNotFoundError, version

found = []
for name in ("bandit", "diff-cover", "mypy", "pip-audit", "pytest", "pytest-cov",
             "pytest-randomly", "ruff"):
    try:
        version(name)
    except PackageNotFoundError:
        continue
    found.append(name)
assert not found, f"dependències de desenvolupament: {found}"
EOF' || fail "$image porta dependències de desenvolupament"

  local leftovers
  leftovers="$(in_image "$image" 0 'find / -xdev \( -name fake_llama.py -o -name failing_server.py \
    -o -name "test_evaluate_*.py" -o -name test_llama_server.py -o -name .coverage \
    -o -name coverage.xml \) -print')" || fail "$image: no s'han pogut buscar els tests"
  [ -z "$leftovers" ] || fail "$image porta tests o informes: $leftovers"
  ok "$image: sense dependències de desenvolupament ni tests"
}

# ── 2-5. Imatge sense pesos ──────────────────────────────────────────────────

start="$(now_ms)"
build --target runtime -t "$RUNTIME_IMAGE" || fail "el build de l'etapa 'runtime' falla"
printf 'Temps de build (runtime): %s ms\n' "$(($(now_ms) - start))"

check_config "$RUNTIME_IMAGE"
check_contents "$RUNTIME_IMAGE"

weights="$(in_image "$RUNTIME_IMAGE" 0 'find / -xdev -type f \( -iname "*.gguf" \
  -o -iname "*.safetensors" -o -iname "pytorch_model*.bin" -o -iname "*.onnx" \
  -o -iname "*.h5" -o \( -size +50M ! -name "*.so" ! -name "*.so.*" \) \) -print')" \
  || fail "no s'han pogut buscar els fitxers de pesos"
[ -z "$weights" ] || fail "l'etapa 'runtime' porta fitxers de pesos o massa grans: $weights"
ok "l'etapa 'runtime' no porta pesos"

docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --network none "$RUNTIME_IMAGE" >/dev/null
code="$(timeout "$RUN_TIMEOUT" docker wait "$NAME")" \
  || fail "sense pesos, el servei no acaba"
[ "$code" = "1" ] || fail "sense pesos, el servei acaba amb codi $code (s'esperava 1)"
docker logs "$NAME" >"$WORK_DIR/no-weights.log" 2>&1
grep -q 'model startup failed' "$WORK_DIR/no-weights.log" \
  || fail "sense pesos, el log no diu 'model startup failed'"
docker rm -f "$NAME" >/dev/null
ok "sense pesos, el servei acaba amb codi 1 i 'model startup failed'"

if [ "$FULL" = 0 ]; then
  echo "PASS (sense pesos; la imatge completa es prova amb --full)"
  exit 0
fi

# ── 6. Imatge completa i SHA-256 ─────────────────────────────────────────────

start="$(now_ms)"
# Sense `--target`: l'etapa per defecte ha de ser la que porta els pesos.
build -t "$MODEL_IMAGE" || fail "el build de la imatge completa falla"
printf 'Temps de build (model): %s ms\n' "$(($(now_ms) - start))"

ZEROS="$(printf '0%.0s' $(seq 1 64))"
for arg in "${SHA_ARGS[@]}"; do
  log="$WORK_DIR/$arg.log"
  if build --progress=plain --build-arg "$arg=$ZEROS" >"$log" 2>&1; then
    fail "el build passa amb un $arg erroni"
  fi
  grep -Eq 'did NOT match|: FAILED' "$log" \
    || { tail -30 "$log" >&2; fail "amb $arg erroni, el build falla per un altre motiu"; }
  awk '
    /^#[0-9]+ \[download +[0-9]+\/[0-9]+\] RUN/ { run[$1] = 1 }
    $2 == "CACHED" { cached[$1] = 1 }
    END { for (id in run) { n++; if (!(id in cached)) bad = 1 } exit (n == 0 || bad) }
  ' "$log" || fail "amb $arg erroni, l'etapa 'download' no surt de la memòria cau"
  ok "un $arg erroni trenca el build sense tornar a baixar els pesos"
done

check_config "$MODEL_IMAGE"
check_contents "$MODEL_IMAGE"

# ── 7. Servei amb models, sense xarxa ────────────────────────────────────────

# Estat HTTP de /health demanat des de dins del contenidor (000 si encara no escolta).
health_status() {
  timeout 30 docker exec "$NAME" python -c '
import urllib.error, urllib.request
try:
    print(urllib.request.urlopen("http://127.0.0.1:8000/health", timeout=10).status)
except urllib.error.HTTPError as error:
    print(error.code)
except OSError:
    print("000")
' 2>/dev/null || echo 000
}

start_service() {
  docker rm -f "$NAME" >/dev/null 2>&1 || true
  docker run -d --name "$NAME" --network none "$MODEL_IMAGE" >/dev/null
}

# `wait_status <estats admesos (regex)>`: en `STATUS` queda el que ha respost.
wait_status() {
  local deadline=$((SECONDS + READY_TIMEOUT))
  while [ "$SECONDS" -lt "$deadline" ]; do
    [ "$(docker inspect "$NAME" --format '{{.State.Running}}')" = "true" ] \
      || fail "el servei s'ha aturat mentre carregava"
    STATUS="$(health_status)"
    [[ "$STATUS" =~ ^($1)$ ]] && return 0
    sleep 0.2
  done
  fail "/health no respon $1 en $READY_TIMEOUT s"
}

start="$(now_ms)"
start_service
wait_status 200
printf 'Temps fins a /health 200: %s ms\n' "$(($(now_ms) - start))"
ok "/health respon 200 sense xarxa"

timeout "$RUN_TIMEOUT" docker exec -i "$NAME" python - <<'EOF' || fail "els endpoints no compleixen el contracte"
import io
import json
import time
import urllib.request

from PIL import Image


def post(path, body, content_type):
    request = urllib.request.Request(
        f"http://127.0.0.1:8000{path}", data=body, headers={"Content-Type": content_type}
    )
    start = time.monotonic()
    with urllib.request.urlopen(request, timeout=90) as response:
        assert response.status == 200, response.status
        result = json.load(response)
    print(f"Temps de {path}: {(time.monotonic() - start) * 1000:.0f} ms")
    assert result["verdict"] in ("allow", "flagged"), "verdict no vàlid"
    return result


text = json.dumps({"text": "Aquesta nit es veu Júpiter des del terrat."}).encode()
result = post("/evaluate/text", text, "application/json")
assert set(result) == {"verdict", "category"}, sorted(result)
assert result["category"] is None or isinstance(result["category"], str)
if result["verdict"] == "allow":
    assert result["category"] is None

# Imatge llisa generada aquí mateix: no cal cap fitxer de prova.
buffer = io.BytesIO()
Image.new("RGB", (640, 480), (40, 90, 160)).save(buffer, "PNG")
result = post("/evaluate/image", buffer.getvalue(), "image/png")
assert set(result) == {"verdict", "score"}, sorted(result)
assert isinstance(result["score"], int | float) and 0 <= result["score"] <= 1
EOF
ok "/evaluate/text i /evaluate/image compleixen el contracte"

# ── 8. Apagada ───────────────────────────────────────────────────────────────

check_stop() {
  local when="$1" start elapsed code oom
  start="$(now_ms)"
  timeout $((STOP_GRACE + 30)) docker stop -t "$STOP_GRACE" "$NAME" >/dev/null \
    || fail "docker stop $when no acaba"
  elapsed=$(($(now_ms) - start))
  code="$(docker inspect "$NAME" --format '{{.State.ExitCode}}')"
  oom="$(docker inspect "$NAME" --format '{{.State.OOMKilled}}')"
  printf 'docker stop %s: %s ms, codi %s\n' "$when" "$elapsed" "$code"
  [ "$oom" = "false" ] || fail "docker stop $when: el contenidor ha mort per memòria"
  [ "$elapsed" -lt $((STOP_MAX * 1000)) ] || fail "docker stop $when triga més de $STOP_MAX s"
  case "$code" in
    0 | 143) ;;
    137) fail "docker stop $when ha acabat amb SIGKILL" ;;
    *) fail "docker stop $when: codi de sortida $code (s'esperava 0 o 143)" ;;
  esac
  ok "docker stop $when acaba sense SIGKILL"
}

check_stop "amb els models carregats"

start_service
# Cal esperar que uvicorn escolti: abans encara no atén el SIGTERM.
wait_status '200|503'
[ "$STATUS" = "503" ] || fail "no s'ha pogut aturar durant la càrrega: ja havia acabat"
check_stop "durant la càrrega"

# ── 9. Mida ──────────────────────────────────────────────────────────────────

for image in "$RUNTIME_IMAGE" "$MODEL_IMAGE"; do
  size="$(docker image inspect "$image" --format '{{.Size}}')"
  printf 'Mida de %s: %s MiB\n' "$image" "$((size / 1024 / 1024))"
done

echo "PASS (imatge completa)"
