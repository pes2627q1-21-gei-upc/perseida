# moderation

Servei de moderació de Perseida (TG-101). És un projecte independent: no importa res de `backend/`.

Encara no hi ha models reals: els proveïdors per defecte de `app/classifiers.py` no estan implementats (tasca 2/7), de manera que el servei arrencat tal qual registra la fallada i acaba.

## Execució i comprovacions

Des de `infra/moderation/`:

```bash
uv sync --locked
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
| 500 | `INTERNAL_ERROR` | fallada del model, sortida de tipus erroni o puntuació fora de rang |
| 503 | `MODEL_NOT_READY` | models encara carregant |

El contingut avaluat no s'escriu mai als logs ni es repeteix als errors.

## Configuració

| Variable | Per defecte | Valors vàlids |
|---|---|---|
| `MODERATION_IMAGE_THRESHOLD` | `0.5` | de 0 a 1 |
| `MODERATION_IMAGE_MAX_BYTES` | `10485760` | enter positiu |

Un valor no vàlid impedeix arrencar.
