# moderation

Servei de moderació de Perseida (TG-101). És un projecte independent: no importa res de `backend/`.

## Models

Els proveïdors per defecte són a `app/classifiers.py`. El servei no descarrega cap pes: tots els fitxers han d'existir abans d'arrencar.

- **Text:** primer les regles de spam (`app/spam.py`; si coincideixen, `flagged` amb categoria `spam` sense cridar el model) i després Sing-Guard 0.8B (GGUF) servit per un `llama-server` fill a `127.0.0.1:18081` (`-t 1 -np 1 -c 2048 --cache-ram 0`; es desactiva la memòria cau de prompts, la mida per defecte de la qual, 8192 MiB a llama.cpp en la revisió `e5cd6e3` (comprovat amb el binari local), supera el límit de memòria del servei; el benefici real no s'ha mesurat). Només s'accepta (`allow`) si la primera línia de la sortida és `safe`. La sortida del fill es descarta.
- **Imatge:** `Falconsai/nsfw_image_detection` amb `torch` (CPU, un fil) i `transformers`.

Les avaluacions es fan d'una en una, text i imatge compartint torn; `/health` respon mentrestant. Si `llama-server` mor, el servei acaba amb codi 1. En apagar-se, el servei atura el fill; no està cobert l'apagat mentre els models encara es carreguen.

### Categories de text

| Categoria | Origen |
|---|---|
| `spam` | regles |
| `sexual`, `crime_violence`, `unethical`, `cybersecurity`, `agent_safety`, `political`, `animal_abuse` | lletra A a G de la resposta del model |
| `null` | resposta marcada sense categoria reconeguda, marcador reservat o text que no cap en el context |

### Límits d'imatge

- Cos de `MODERATION_IMAGE_MAX_BYTES` com a màxim.
- Límit de píxels (mida declarada, abans de descodificar): 50 milions per a JPEG i MPO, i 25 milions per a PNG, WEBP i GIF. Per sobre del límit: `UNREADABLE_IMAGE`.
- Formats admesos: JPEG (també MPO), PNG, WEBP i GIF. Qualsevol altre és `UNREADABLE_IMAGE`.
- Les imatges animades es rebutgen (`UNREADABLE_IMAGE`); de les fotos MPO només s'avalua la primera.
- Els modes d'alta profunditat (`I`, `I;16`, `F`) es rebutgen (`UNREADABLE_IMAGE`).
- S'avalua una còpia RGB reduïda a 448 px com a màxim, amb l'orientació EXIF aplicada.
- Les imatges amb transparència s'avaluen dues vegades, sobre fons blanc i sobre fons negre, i el `score` és el màxim.

### Provisional, no validat

- La qualitat de les regles de spam i dels dos models, i el llindar d'imatge.
- La categoria de text: la resposta es talla a 8 tokens.
- Els temps màxims: 60 s per petició al model de text i 120 s per arrencar `llama-server`.
- Els límits de píxels (50 i 25 milions).

### Limitacions observades en local

- Els textos amb certs marcadors reservats i els que no caben en el context de `llama-server` (`-c 2048`) surten `flagged` sense categoria. Un text de menys de 1000 caràcters pot no cabre-hi (molts emojis o caràcters CJK poc freqüents).
- Això no garanteix que el model de text no es pugui manipular; el veredicte no és una garantia.

## Execució i comprovacions

Des de `infra/moderation/`:

```bash
uv sync --locked
MODERATION_LLAMA_SERVER_BIN=/ruta/llama-server \
MODERATION_TEXT_MODEL_PATH=/ruta/model.gguf \
MODERATION_IMAGE_MODEL_DIR=/ruta/nsfw_image_detection \
uv run uvicorn --factory app.main:create_app
uv run pytest --cov
uv run ruff check .
uv run ruff format --check .
uv run mypy .
uv run bandit -c pyproject.toml -r app -ll --ignore-nosec
uv run pip-audit
```

## Imatge Docker

El context de build és `infra/moderation/` (`Dockerfile` i `.dockerignore`; al context només hi entra el que la imatge copia). L'etapa per defecte, `model`, porta els pesos; `runtime` és el servei sense pesos.

```bash
# des de l'arrel del repositori
docker build --target runtime -t perseida-moderation:runtime infra/moderation   # sense pesos
docker build -t perseida-moderation infra/moderation                            # amb pesos

bash infra/scripts/test-moderation-image.sh          # prova sense pesos (la de la CI)
bash infra/scripts/test-moderation-image.sh --full   # prova la imatge completa (baixa els pesos)
```

La CI (job `moderation-image`) passa `hadolint` i la prova sense pesos: no descarrega cap model. A les PR només s'executa si canvia el `Dockerfile`, `.dockerignore`, el codi d'`app/`, `pyproject.toml`, `uv.lock`, `MODELS_NOTICE.txt`, l'script de prova o `ci.yml`; als push a `develop` i `main`, sempre. La prova `--full` es fa en local.

La baixada dels pesos fa 3 intents per fitxer, amb 60 s com a màxim sense resposta i 900 s per intent. Si tots fallen, el build falla.

La imatge corre amb l'UID 1001, escolta al port 8000, no porta `HEALTHCHECK` i no necessita xarxa en execució (`HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`). `llama-server` es compila amb una biblioteca de CPU per variant i es tria en arrencar (`GGML_NATIVE=OFF`, `GGML_BACKEND_DL=ON`, `GGML_CPU_ALL_VARIANTS=ON`), sense UI ni TLS.

### Versions

| Component | Versió |
|---|---|
| Base | `python:3.14.9-slim@sha256:35caba83af2fe6da9a5d922f9b0156f21d1246a48278c58a08bd253303ba42e8` (Debian 13) |
| uv | `0.13.5` |
| Dependències de Python | les d'`uv.lock`, sense les de desenvolupament (`torch==2.15.0+cpu`) |
| llama.cpp | `e5cd6e34ba1070a3e39c49d2388d7f188ef4fe35` ([repositori](https://github.com/ggml-org/llama.cpp)) |
| Paquets apt | `build-essential`, `cmake`, `git` (compilació) i `libgomp1` (final), sense versió fixada |

### Pesos i llicències

| Origen i revisió | Fitxer | SHA-256 | Llicència |
|---|---|---|---|
| [inclusionAI/SingGuard-0.8b-GGUF](https://huggingface.co/inclusionAI/SingGuard-0.8b-GGUF) `1b9798ab5769e5764a24cf8f34b1307f2c29277b` | `Sing-Guard-0.8b-Q4_K_M.gguf` | `ffdad28c5baa6b7575b6f63c3da52577476fc6f43f1348bb7dd489692fb54f49` | Apache-2.0 declarada a la fitxa |
| [Falconsai/nsfw_image_detection](https://huggingface.co/Falconsai/nsfw_image_detection) `96cb0d0342c7afb80cab76ecc58b265fa44da256` | `model.safetensors` | `97b2ce64ec146884b37f98ee7944ca4891aa72f6827dc0cb10684a1cbecd5830` | apache-2.0 declarada a la fitxa |
| mateixa | `config.json` | `cd8c0a19566f199b5c64da402f1d6a9daf80d094fe6536befb060a2cc59449c2` | mateixa |
| mateixa | `preprocessor_config.json` | `a34861a24e781942424ad790b82bc99348404a2e64ea882de88c40905851698d` | mateixa |

La imatge completa inclou aquests avisos a `/models/NOTICE` (font: `MODELS_NOTICE.txt`) i la llicència MIT de llama.cpp a `/opt/llama/LICENSE`.

## Ús amb Docker Compose

El servei `moderation` té el perfil `moderation`: sense activar-lo no arrenca. Des d'`infra/`:

```bash
docker compose --profile moderation up -d --build moderation
```

Per aturar i netejar també cal el perfil:

```bash
docker compose --profile moderation down                # tot el projecte
docker compose --profile moderation rm -sf moderation   # només aquest servei
```

Sense `--profile`, `down` deixa en marxa el servei del perfil, no esborra la xarxa i surt amb codi 0 (observat amb Compose 5.8.1 i un projecte mínim).

- En local, l'override construeix la imatge amb pesos. Sense `--build`, Compose la construeix si falta, però no la reconstrueix quan canvia el codi (observat només amb Compose 5.8.1 i un projecte mínim).
- `docker-compose.yml` sol no construeix ni descarrega la imatge: `perseida-moderation:latest` ha de ser ja a la màquina.
- No publica ports: només és a la xarxa `internal`. `api` no en depèn per arrencar.
- Límits: 1 CPU i 2300 MiB. El healthcheck demana `/health`, amb un `start_period` de 180 s sense validar.
- Producció no l'arrenca.

## Contracte

| Endpoint | Petició | Resposta 200 |
|---|---|---|
| `GET /health` | | `{"status":"ok"}`; mentre carrega, 503 `{"status":"loading"}` |
| `POST /evaluate/text` | JSON `{"text": "..."}`: no en blanc, màxim 1000 caràcters, cap altre camp; cos de 16384 bytes com a màxim | `{"verdict":"allow"\|"flagged","category":string\|null}` (`category` només si és `flagged`) |
| `POST /evaluate/image` | els bytes de la imatge com a cos | `{"verdict":"allow"\|"flagged","score":0..1}` (`flagged` si `score >= llindar`) |

`/health` respon 200 quan els dos models s'han carregat i el de text s'ha escalfat. Si la càrrega o l'escalfament fallen, el procés acaba amb codi 1.

### Errors

`application/problem+json` amb `type`, `title`, `status`, `detail` i `code`. L'entrada es valida abans de comprovar si els models estan llestos.

| Estat | `code` | Cas |
|---|---|---|
| 400 | `UNREADABLE_IMAGE` | cos buit o imatge il·legible |
| 404 | `NOT_FOUND` | ruta inexistent |
| 405 | `METHOD_NOT_ALLOWED` | mètode no permès (amb la capçalera `Allow`) |
| 413 | `IMAGE_TOO_LARGE` | imatge més gran que el màxim |
| 413 | `TEXT_TOO_LARGE` | cos de `/evaluate/text` de més de 16384 bytes; es deixa de llegir en superar-los |
| 422 | `VALIDATION_ERROR` | cos de text no vàlid o que no es pot interpretar |
| 500 | `INTERNAL_ERROR` | fallada del model, sortida de tipus erroni, puntuació no vàlida (en imatge, es comprova la de cada avaluació) o falta de memòria (també en descodificar la imatge); el log només en recull el tipus d'error |
| 503 | `MODEL_NOT_READY` | models encara carregant |

El contingut avaluat no s'escriu mai als logs ni es repeteix als errors.

## Configuració

| Variable | Per defecte | Valors vàlids |
|---|---|---|
| `MODERATION_LLAMA_SERVER_BIN` | cap (obligatòria) | fitxer binari `llama-server` |
| `MODERATION_TEXT_MODEL_PATH` | cap (obligatòria) | fitxer GGUF de Sing-Guard |
| `MODERATION_IMAGE_MODEL_DIR` | cap (obligatòria) | directori amb el model d'imatge |
| `MODERATION_IMAGE_THRESHOLD` | `0.5` | de 0 a 1 |
| `MODERATION_IMAGE_MAX_BYTES` | `10485760` | enter positiu |

Un valor no vàlid impedeix arrencar. Si falta un camí o no existeix, la càrrega falla i el procés acaba amb codi 1.

`torch` ve de l'índex CPU de PyTorch (`pyproject.toml`).
