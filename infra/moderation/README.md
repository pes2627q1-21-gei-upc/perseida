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

Comprovació de la llicència de Falconsai (04/12/2026, API i fitxa de Hugging Face, revisió `96cb0d0342c7afb80cab76ecc58b265fa44da256`). **No és una revisió legal.**

- Les metadades de la fitxa declaren `license: apache-2.0`.
- El repositori del model no conté cap fitxer `LICENSE` ni `NOTICE`.
- La fitxa diu que el model s'ha ajustat amb un conjunt propietari d'unes 80.000 imatges, no publicat.
- El model base que cita, `google/vit-base-patch16-224-in21k`, també declara apache-2.0 (comprovat a la revisió d'aquell dia, no fixada).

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

## Mesura de càrrega a la VM

`infra/scripts/measure_moderation.py` (stdlib) mesura el contenidor sota càrrega i en dona el veredicte. L'executa una persona a la VM, sense tocar `/opt/perseida` ni el projecte Compose.

> [!note] Criteri que aplica l'script
> Criteri 3 de la US, redefinit el 04/12/2026: sense OOM, reinicis ni errors, i la VM sempre amb almenys 500 MiB disponibles (llindar sense validar). L'script l'aplica, i a la mesura del 04/12/2026 a la VM va donar «compleix». No comprova els reinicis ni els OOM de la resta de la pila (vegeu «Com llegir l'informe»).

> [!warning] Pot deixar producció sense memòria
> La VM és la de producció: 1 vCPU, 3,8 GiB, sense swap. El 04/12/2026 s'hi van observar 3,0 GiB disponibles amb la pila en marxa (pot variar). Durant la mesura el servei pot arribar a 2300 MiB i el contenidor de càrrega a 128 MiB més. Marges estimats, no mesurats (1 GiB = 1024 MiB):
>
> - Amb els 3,0 GiB observats: 3072 − 2300 − 128 = 644 MiB (uns 0,63 GiB).
> - Amb el mínim per començar, 2,4 GiB: 2457,6 − 2300 − 128 = 29,6 MiB, per sota dels 150 MiB de l'avortament i dels 500 MiB del criteri. **Poder començar no garanteix que hi hagi marge.**
>
> La mesura del 04/12/2026 amb l'script d'ara (2300 MiB) va mostrejar un mínim disponible d'uns 1,83 GiB. Ni la protecció d'`--oom-score-adj` ni el llindar d'avortament s'han validat. Pot provocar un OOM.
>
> - Feu-ho en hores de poc ús i amb algú pendent de l'API, que anirà lenta mentre dura (una sola vCPU).
> - **No desplegueu** mentre dura la mesura.

### Preparació

1. A la VM, amb el vostre usuari, executeu `docker ps`. Ha de funcionar **sense `sudo`**: si falla, pareu aquí. L'script no es pot executar així, i no ho resolgueu amb `--without-api`.
2. A la VM, comproveu el **disc** (no la memòria RAM):

```bash
df -h . /var/lib/docker /var/lib/containerd
```

   No continueu amb menys de **8 GB de disc lliures** a la partició de la carpeta on copieu l'arxiu i a la de la imatge, que pot anar a `/var/lib/docker` o a `/var/lib/containerd` (si una de les dues carpetes no existeix, `df` ho diu i compta l'altra). És una estimació: uns 3,6 GB de la imatge, uns 1,2 GB de l'arxiu i uns 3 GB de marge perquè producció no es quedi sense disc. L'espai lliure de la VM (uns 20 GB) no s'ha verificat.
3. Al portàtil, des de l'arrel del repositori, construïu i deseu la imatge, amb l'arxiu fora de l'arbre del repositori. No la publiqueu a cap registre.

```bash
docker build -t perseida-moderation infra/moderation
docker save perseida-moderation:latest | gzip > ~/perseida-moderation.tar.gz
```

4. Una persona copia a la VM `~/perseida-moderation.tar.gz` i `infra/scripts/measure_moderation.py`, en una carpeta fora de l'arbre del repositori.
5. A la VM, des de la carpeta amb els dos fitxers (el contenidor de càrrega llegeix l'script amb un altre usuari). `docker load` també carrega producció (disc i CPU): feu-ho en hores de poc ús i vigilant l'API.

```bash
docker load -i perseida-moderation.tar.gz
chmod 644 measure_moderation.py
```

### Mesura

Mentre dura, no llanceu còpies de seguretat ni altres tasques pesades a la VM.

En un segon terminal, vigileu l'API i la memòria mentre dura:

```bash
watch -n 5 "docker inspect -f '{{.State.Health.Status}} {{.RestartCount}}' perseida-api; free -h"
```

Si la VM no reconeix el vostre terminal (per exemple, `xterm-kitty`), poseu `TERM=xterm-256color` davant de `watch`.

Al primer terminal, **abans de cada mesura**, buideu la memòria cau del host (pas obligatori):

```bash
sudo sh -c 'sync; echo 3 > /proc/sys/vm/drop_caches'
```

> [!warning] Afecta producció
> Buida la memòria cau de tot el host: durant una estona les lectures de disc, incloses les de la base de dades, aniran més lentes.

El motiu, verificat en local: els fitxers dels pesos només es comptabilitzen al contenidor si és ell qui els llegeix primer. Amb la memòria cau calenta, el contenidor gasta molt menys del seu límit i el veredicte pot sortir diferent.

L'script no comprova ni registra si la memòria cau s'ha buidat: un «compleix» obtingut sense haver-la buidat just abans **no és vàlid**. Si `sudo` o `drop_caches` fallen, **no mesureu**.

Tot seguit, executeu l'script. No arrenqueu cap contenidor a mà: ho fa ell i, en acabar, els elimina.

```bash
python3 measure_moderation.py > resultat.json; echo "codi $?"
```

- El contenidor mesurat té 2300 MiB (`--memory` i `--memory-swap`), el mateix límit que al Compose. El Compose no fixa `memswap_limit`; la diferència només importa en un host amb swap, i la VM no en té. El kernel de la VM (5.15) no té `memory.peak` (arriba amb el 5.19) i l'script no el fa servir: **no s'obté la xifra del pic** del contenidor.
- Arrenca `perseida-moderation-mesura` (1 CPU, 2300 MiB sense swap, sense política de reinici, xarxa `perseida_internal`) i un contenidor temporal (`perseida-moderation-mesura-carrega`) que espera `/health` 200 i envia: imatges WEBP amb transparència de 25 MP (d'un sol color), ràfagues concurrents i una sèrie de textos diferents de 1000 caràcters (200 per defecte; amb `--texts N` per sota de 200 mai compleix).
- Durada amb 200 textos: a la VM, 1110 s (uns 19 minuts) el 04/12/2026. No mostra progrés i no s'ha de tancar la sessió.
- No comença (codi `2`) si algun dels dos contenidors ja existeix, si hi ha menys de 2,4 GiB disponibles abans d'arrencar el servei, si l'API no existeix o no està `healthy`, o si no es pot arrencar el servei o llegir `memory.events`.
- Avorta (mata primer el servei i després la càrrega) si el host baixa de 150 MiB disponibles (llindar sense validar) o no es pot llegir la dada, o si `perseida-api` deixa d'estar `healthy`. La memòria es vigila a part, també mentre el servei arrenca i carrega els models, encara que una ordre de Docker s'encalli. El healthcheck de l'API triga desenes de segons a marcar-ho i no es vigila cap altre servei.
- `--without-api` mesura sense vigilar l'API (les guardes de memòria continuen): només per a proves fora de producció.
- Amb Ctrl-C, SIGHUP o SIGTERM també elimina els contenidors abans de sortir; la neteja pot trigar uns segons i les senyals següents s'ignoren.
- En acabar, espera fins a 30 s que es pugui escriure l'informe a la sortida; si no es llegeix a temps, es pot perdre o quedar tallat.
- **No feu servir Ctrl-Z ni Ctrl-\\**: l'un deixa l'script aturat sense vigilar i l'altre el mata sense netejar, i en tots dos casos els contenidors continuen en marxa. Si passa, feu l'aturada manual.
- Codi de sortida: `0` compleix; `1` no compleix, avortada, interrompuda o error inesperat; `2` no s'ha començat. Si el senyal arriba durant les comprovacions inicials, abans de crear cap contenidor, el codi és el del senyal al terminal: `130` (Ctrl-C), `143` (SIGTERM) o `129` (SIGHUP).

### Aturada manual i pèrdua de la connexió

Si veieu problemes, atureu-ho a mà des d'un altre terminal:

```bash
docker rm -f perseida-moderation-mesura perseida-moderation-mesura-carrega
```

Si cau l'SSH, torneu-vos a connectar **de seguida**, executeu l'ordre anterior i comproveu-ho amb la secció de neteja. No doneu per fet que l'script s'ha assabentat de la desconnexió, i si algú el mata amb `kill -9` no pot netejar res.

### Com llegir l'informe

El veredicte falla, amb aquests motius a `reasons`:

| Motiu | Quan |
|---|---|
| `memory` | el mínim mostrejat de `MemAvailable` del host és inferior a 500 MiB (llindar sense validar) |
| `oom` | `OOMKilled` o `oom_kill` del contenidor mesurat |
| `restarts` | `RestartCount` del contenidor mesurat més gran que 0 |
| `no_requests`, `requests_failed` | no es fa cap petició, o en falla alguna |
| `too_few_texts` | la sèrie té menys de 200 textos |
| `incomplete_load` | el recompte no és de 51 peticions més els textos de la sèrie |
| `missing_data` | falta alguna dada, també si no hi ha cap mostra de memòria del host |

La memòria es decideix amb `measurement.min_host_available_bytes`: el mínim de `MemAvailable` del host, llegit amb una pausa d'1 s, des d'abans de crear el contenidor del servei fins a la neteja. El comptador `max` de `memory.events` només s'informa (`memory_events` porta el fitxer sencer) i no decideix.

Una mesura avortada o interrompuda (camp `aborted`) tampoc compleix i queda sense `memory.events`, `OOMKilled` ni reinicis (`missing_data`): s'elimina el servei sense llegir-los. El mínim de memòria només cobreix fins a l'avortament.

> [!warning] Què no demostra l'informe
> - `restarts: 0` **no prova que no hi hagi hagut cap reinici**: el contenidor mesurat es crea sense política de reinici (el Compose fa servir `unless-stopped`). Una caiguda es veuria com a peticions fallides o dades que falten.
> - L'script no comprova els reinicis ni els OOM de la resta de la pila: només vigila que `perseida-api` continuï `healthy`.

La resta només s'informa i **no decideix**: latències i aquestes xifres, en bytes, mostrejades (poden perdre pics o baixades curtes):

| Camp del JSON | Què és |
|---|---|
| `max_sampled_anon_bytes` | màxim de memòria anònima del contenidor |
| `max_sampled_current_minus_inactive_file_bytes` | màxim de `memory.current` menys `inactive_file` del contenidor |
| `host_mem_available_before_service_bytes` | `MemAvailable` del host abans d'arrencar el contenidor del servei |
| `min_sampled_host_mem_available_bytes` | la mateixa xifra que `measurement.min_host_available_bytes`, que és la que decideix |

Dades històriques d'unes proves en local amb la primera versió (límit de 2300 MiB i `memory.peak`), preses abans que l'script arrenqués el servei i tingués les guardes de memòria:

| Memòria cau en arrencar | `memory.peak` |
|---|---|
| calenta | 1305 MiB |
| buida | 2300 MiB (el límit), sense OOM ni peticions fallides |

El màxim mostrejat de `memory.current - inactive_file` va ser de 2131 MiB. Amb la versió anterior (2252 MiB i `max`) hi ha una sola prova local (04/12/2026, `--without-api --texts 10`, sense buidar la memòria cau, estat no controlat): `max` 1692, sense OOM ni peticions fallides, «no compleix» per `memory` i `too_few_texts`.

> [!note] Resultat a la VM (04/12/2026, 21:55-22:14 CET)
> Script d'ara, límit de 2300 MiB i memòria cau buidada: «compleix», codi 0, sense OOM, reinicis ni peticions fallides (251 de 251), mínim disponible mostrejat d'uns 1,83 GiB (1876 MiB), `max` 274. Dades completes, i les de la mesura anterior, a [la nota del component](../../obsidian_vault/arquitectura/components/moderation.md).

Limitació acceptada: les imatges de la càrrega són d'un sol color. Una foto real pot gastar més memòria en descodificar-se; no s'ha mesurat.

### Neteja (sempre, encara que falli)

```bash
docker rm -f perseida-moderation-mesura perseida-moderation-mesura-carrega   # «No such container» és normal
docker ps -a | grep mesura                                                   # no ha de sortir res
docker inspect -f '{{.State.Health.Status}}' perseida-api
```

Opcionalment, si no s'ha de repetir: `docker image rm perseida-moderation:latest` i esborrar `perseida-moderation.tar.gz` (a la VM i al portàtil).

Com a resultat, enganxeu el JSON sencer de `resultat.json` (no conté el contingut enviat), el codi de sortida, els missatges d'error del terminal i si l'API s'ha mantingut `healthy`. Junt amb el JSON, indiqueu que l'ordre de buidar la memòria cau s'ha executat sense error just abans de mesurar.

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
