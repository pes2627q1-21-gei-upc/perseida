# =============================================================================
# Perseida – imatge del servei `moderation` (TG-101). Context: infra/moderation.
#
#   base ─┬─ llama-build   compila llama-server
#         ├─ deps          venv de producció amb uv
#         ├─ runtime       servei SENSE pesos (l'única que construeix la CI)
#         └─ download      baixa els pesos per revisió
#              └─ verify   comprova els SHA-256
#   runtime ── model       runtime + pesos (per defecte)
# =============================================================================

FROM python:3.14.9-slim@sha256:35caba83af2fe6da9a5d922f9b0156f21d1246a48278c58a08bd253303ba42e8 AS base

# ── llama-server ─────────────────────────────────────────────────────────────
FROM base AS llama-build

ARG LLAMA_CPP_REVISION=e5cd6e34ba1070a3e39c49d2388d7f188ef4fe35

# Sense versions als paquets apt: Debian retira les antigues del repositori.
# hadolint ignore=DL3008
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential cmake git \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /src
RUN git init --quiet \
 && git fetch --quiet --depth 1 https://github.com/ggml-org/llama.cpp "${LLAMA_CPP_REVISION}" \
 && git checkout --quiet FETCH_HEAD \
 && test "$(git rev-parse HEAD)" = "${LLAMA_CPP_REVISION}"

# Portable: sense optimitzacions de la màquina que compila; hi ha una biblioteca
# de CPU per variant i ggml tria en arrencar. Sense UI (ni la baixa), tests ni TLS.
# $ORIGIN: l'executable troba les biblioteques al seu propi directori.
RUN cmake -S . -B build \
      -DCMAKE_BUILD_TYPE=Release \
      -DBUILD_SHARED_LIBS=ON \
      -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON \
      -DCMAKE_INSTALL_RPATH='$ORIGIN' \
      -DGGML_NATIVE=OFF \
      -DGGML_BACKEND_DL=ON \
      -DGGML_CPU_ALL_VARIANTS=ON \
      -DGGML_CCACHE=OFF \
      -DLLAMA_BUILD_TESTS=OFF \
      -DLLAMA_BUILD_EXAMPLES=OFF \
      -DLLAMA_BUILD_APP=OFF \
      -DLLAMA_BUILD_UI=OFF \
      -DLLAMA_USE_PREBUILT_UI=OFF \
      -DLLAMA_OPENSSL=OFF \
 && cmake --build build --target llama-server --parallel "$(nproc)" \
 && mkdir -p /opt/llama \
 && cp -a build/bin/llama-server build/bin/*.so* LICENSE /opt/llama/

# ── Dependències de producció ────────────────────────────────────────────────
FROM base AS deps

# La mateixa versió d'uv que la CI.
ARG UV_VERSION=0.13.5
RUN pip install --no-cache-dir "uv==${UV_VERSION}"

# /app, com a `runtime`: els scripts del venv porten el camí absolut.
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN UV_PYTHON_DOWNLOADS=never uv sync \
      --locked \
      --no-dev \
      --no-install-project \
      --no-cache \
      --compile-bytecode

# ── Servei sense pesos ───────────────────────────────────────────────────────
FROM base AS runtime

ENV PATH="/app/.venv/bin:$PATH" \
    VIRTUAL_ENV=/app/.venv \
    PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    MODERATION_LLAMA_SERVER_BIN=/opt/llama/llama-server \
    MODERATION_TEXT_MODEL_PATH=/models/text/Sing-Guard-0.8b-Q4_K_M.gguf \
    MODERATION_IMAGE_MODEL_DIR=/models/image

# libgomp1: OpenMP, el necessita llama-server.
# hadolint ignore=DL3008
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 \
 && rm -rf /var/lib/apt/lists/* \
 && groupadd --gid 1001 appgroup \
 && useradd --uid 1001 --gid appgroup --no-create-home --shell /usr/sbin/nologin appuser \
 && pip uninstall -y pip

WORKDIR /app

# Tot queda propietat de root: el servei només necessita llegir.
COPY --from=llama-build /opt/llama /opt/llama
COPY --from=deps /app/.venv /app/.venv
COPY app/ ./app/

USER 1001
EXPOSE 8000

# Sense ENTRYPOINT ni HEALTHCHECK.
CMD ["uvicorn", "--factory", "app.main:create_app", "--host", "0.0.0.0", "--port", "8000"]

# ── Baixada dels pesos ───────────────────────────────────────────────────────
# Sense els SHA-256: canviar-ne un no ha de tornar a baixar res.
FROM base AS download

ARG TEXT_MODEL_REVISION=1b9798ab5769e5764a24cf8f34b1307f2c29277b
ARG IMAGE_MODEL_REVISION=96cb0d0342c7afb80cab76ecc58b265fa44da256

# 3 intents per fitxer: 60 s sense resposta o 900 s en total tallen l'intent.
# urlretrieve falla si arriben menys bytes que els de Content-Length.
WORKDIR /models
RUN set -eu; \
    fetch() { \
      for attempt in 1 2 3; do \
        timeout 900 python -c 'import socket, sys, urllib.request; socket.setdefaulttimeout(60); urllib.request.urlretrieve(*sys.argv[1:])' \
          "$1" "$2" && return 0; \
        echo "attempt ${attempt}/3 failed: $1" >&2; \
        sleep 5; \
      done; \
      return 1; \
    }; \
    mkdir text image; \
    fetch "https://huggingface.co/inclusionAI/SingGuard-0.8b-GGUF/resolve/${TEXT_MODEL_REVISION}/Sing-Guard-0.8b-Q4_K_M.gguf" \
      text/Sing-Guard-0.8b-Q4_K_M.gguf; \
    for file in model.safetensors config.json preprocessor_config.json; do \
      fetch "https://huggingface.co/Falconsai/nsfw_image_detection/resolve/${IMAGE_MODEL_REVISION}/${file}" \
        "image/${file}"; \
    done

# ── Comprovació dels SHA-256 ─────────────────────────────────────────────────
FROM download AS verify

ARG TEXT_MODEL_SHA256=ffdad28c5baa6b7575b6f63c3da52577476fc6f43f1348bb7dd489692fb54f49
ARG IMAGE_MODEL_SHA256=97b2ce64ec146884b37f98ee7944ca4891aa72f6827dc0cb10684a1cbecd5830
ARG IMAGE_CONFIG_SHA256=cd8c0a19566f199b5c64da402f1d6a9daf80d094fe6536befb060a2cc59449c2
ARG IMAGE_PREPROCESSOR_SHA256=a34861a24e781942424ad790b82bc99348404a2e64ea882de88c40905851698d

WORKDIR /models
RUN printf '%s  %s\n' \
      "${TEXT_MODEL_SHA256}" text/Sing-Guard-0.8b-Q4_K_M.gguf \
      "${IMAGE_MODEL_SHA256}" image/model.safetensors \
      "${IMAGE_CONFIG_SHA256}" image/config.json \
      "${IMAGE_PREPROCESSOR_SHA256}" image/preprocessor_config.json \
      > /tmp/SHA256SUMS \
 && sha256sum --strict --check /tmp/SHA256SUMS

# ── Imatge completa (per defecte) ────────────────────────────────────────────
FROM runtime AS model

# Una sola còpia, sense chown ni chmod posteriors: duplicarien els pesos en capes.
COPY --from=verify /models /models
COPY MODELS_NOTICE.txt /models/NOTICE
