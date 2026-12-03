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
