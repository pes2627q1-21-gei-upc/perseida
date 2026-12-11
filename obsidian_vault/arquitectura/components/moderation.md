---
titol: "Component: moderation"
tipus: component
estat: vigent
data: "2026-12-12"
us: ["TG-85", "TG-37", "TG-81", "TG-101", "TG-64", "TG-470", "TG-68", "TG-80", "TG-740", "TG-812"]
font: "US TG-101 (#510); US TG-101 (#511); US TG-101 (#512); infra/moderation (branques feature/TG-101-moderation-inferencia i feature/TG-101-moderation-imatge); mesures locals de la imatge (03/12/2026); informe de l'spike de moderació (§0 i §14); ADR-0041; US TG-101 (#513): infra/docker-compose.yml, infra/docker-compose.override.yml, infra/scripts/measure_moderation.py i proves locals; decisió de l'equip sobre com es mesura el criteri 3; la precisió «amb tota la pila en marxa» sobre la RAM disponible ve de la persona responsable (03/12/2026); TG-101 (#513): primer intent de mesura a la VM, 3,0 GiB disponibles observats i criteri de memòria amb memory.events aprovat (04/12/2026); primera mesura a la VM, amb la versió anterior de l'script (04/12/2026, 15:44-16:03 CET) i decisió de la persona responsable sobre el criteri 3; decisions de l'equip comunicades per la persona responsable (04/12/2026): redefinició del criteri 3, enviament d'una en una i còpia manual provisional de la imatge; TG-101 (#513): script adaptat al criteri redefinit i US de Taiga ja canviada (04/12/2026, comunicat per la persona responsable); segona mesura a la VM amb l'script adaptat i 2300m (04/12/2026, 21:55-22:14 CET, sortida enganxada per la persona responsable); TG-101 (#514): client del backend i prova manual local (04/12/2026), branca feature/TG-101-moderation-client; TG-101 (#515): backend/scripts/evaluate_moderation.py, backend/tests/moderation_dataset/text.jsonl, backend/tests/unit/scripts/test_evaluate_moderation.py, execució local a mà i revisió del conjunt per la persona responsable (04/12/2026); TG-101 (#516): comprovació de la llicència de Falconsai a l'API i la fitxa de Hugging Face (04/12/2026) i .github/workflows/ci.yml, branca feature/TG-101-moderation-docs; TG-740 i backend/app/infrastructure/reports (04/12/2026); TG-81 (#707): backend/app/domain (05/12/2026); TG-81 (#708): backend/app/infrastructure/moderation (cua persistent, 06/12/2026); TG-81 (#710): backend/app/application/moderation/worker.py, backend/app/infrastructure/moderation (worker, 07/12/2026); TG-81 (#712): ModerationStatusNotifier i backend/app/infrastructure/moderation/status_notifier.py (08/12/2026); TG-81 (#713): estat al client (08/12/2026); TG-81 (#714): ADR-0048 (08/12/2026); TG-68, tasques #836 a #841 i decisions de la persona responsable (07/12/2026), branca feature/TG-68-Publicacions-de-24-hores-backend"
etiquetes: [component, moderation, singguard, falconsai]
---

# moderation

## Responsabilitat

Microservei independent que avalua text i imatges amb models locals i retorna `allow` o `flagged`. La moderació és asíncrona: el contingut espera en una cua persistent i no es difon fins a rebre `allow`; el marcat va a revisió humana (TG-81) i `flagged` no és un rebuig automàtic. La imatge de les publicacions (TG-96) la modera el worker de TG-81; les publicacions de 24 h (TG-68) neixen `pending` i només les veu l'autora fins que el veredicte les aprova. Decisió, mesures i límits no validats a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].

No fa: `off_topic`, context de la conversa, pujada d'imatges, cua de revisió ni accions sobre comptes (fora d'abast de TG-101).

## Tecnologia i versió

- Python i FastAPI a `infra/moderation/`: paquet pla `app/`, sense capes hexagonals (excepció a [[0004-arquitectura-hexagonal-i-tdd-al-domini]] i [[0016-ports-i-entitats-riques-al-domini]] perquè és un microservei a part).
- Text: regles de spam (provisionals) i, si no coincideixen, SingGuard-0.8b (GGUF Q4_K_M, llama.cpp `e5cd6e3`, `thinking_type=fast`, `enable_thinking=false`) servit per un `llama-server` fill a `127.0.0.1` (un fil, `-c 2048`, `--cache-ram 0`).
- Imatge: `Falconsai/nsfw_image_detection` (torch `2.15.0+cpu`, un fil; `transformers` `5.25.1`; Pillow `13.0.0`). Llicència: apache-2.0 declarada a la fitxa.
- Els pesos i el binari es llegeixen de rutes locals; en execució el servei no descarrega res (a la imatge, els pesos es baixen durant el build).
- Desplegament: servei del Docker Compose amb el perfil `moderation` (vegeu «Docker Compose»); producció encara no l'arrenca.

## Imatge Docker

`infra/moderation/Dockerfile`, amb context `infra/moderation/`. Ordres, versions, revisions, SHA-256 i llicències: [README del servei](../../../infra/moderation/README.md#imatge-docker).

| Etapa | Contingut |
|---|---|
| `base` | `python:3.14.9-slim` fixada per digest |
| `llama-build` | compila `llama-server` |
| `deps` | entorn virtual de producció amb `uv` |
| `runtime` | el servei sense pesos; és l'única que construeix la CI (vegeu [[qualitat]]) |
| `download` | baixa els pesos per revisió fixada |
| `verify` | comprova els SHA-256 |
| `model` (per defecte) | `runtime` més els pesos verificats |

- Els pesos van **dins la imatge**: es baixen al build per revisió i es comproven amb SHA-256.
- Usuari amb UID 1001, port 8000, sense `HEALTHCHECK`.
- No necessita xarxa en execució (`HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`).
- `llama.cpp` es compila a la imatge amb una biblioteca de CPU per variant, que es tria en arrencar (`GGML_NATIVE=OFF`, `GGML_BACKEND_DL=ON`, `GGML_CPU_ALL_VARIANTS=ON`), sense UI ni TLS.
- Els paquets apt no tenen versió fixada.
- La baixada fa 3 intents per fitxer (60 s com a màxim sense resposta i 900 s per intent). Amb menys d'uns 0,6 MB/s, aquest límit no permet baixar el GGUF.

### Llicències

- SingGuard: Apache-2.0 declarada a la fitxa. Falconsai: apache-2.0 declarada a la fitxa.
- Comprovació de Falconsai (04/12/2026, API i fitxa de Hugging Face, revisió `96cb0d0342c7afb80cab76ecc58b265fa44da256`; **no és una revisió legal**): les metadades declaren `license: apache-2.0`; el repositori del model no té cap fitxer `LICENSE` ni `NOTICE`; la fitxa diu que s'ha ajustat amb un conjunt propietari d'unes 80.000 imatges, no publicat; el model base que cita, `google/vit-base-patch16-224-in21k`, també declara apache-2.0 (revisió d'aquell dia, no fixada).
- La imatge completa porta els avisos dels pesos a `/models/NOTICE` i la llicència MIT de llama.cpp a `/opt/llama/LICENSE`.

> [!todo] Pendent de decidir abans de publicar la imatge
> No s'ha decidit de manera definitiva si la imatge es publicarà; provisionalment es copia a mà (vegeu «Docker Compose»). Abans caldria resoldre els avisos de llicència de les biblioteques incloses a llama.cpp i la procedència dels models base.

### Mesures locals

> [!warning] No són de la VM
> Portàtil, perfil `balanced`, sense `cpus` ni `mem_limit`. Són orientatives.

| Mesura | Resultat |
|---|---|
| Build de `runtime` des de zero | 282 s |
| `/health` 200 des de l'arrencada | uns 13 s |
| Avaluació d'un text | uns 1 s |
| Avaluació d'una imatge llisa | uns 0,4 s |
| `docker stop` amb els models carregats | uns 1,1 s, codi 0 |
| `docker stop` durant la càrrega (dues execucions) | uns 0,35-0,7 s, codi 0 |
| `.Size` de `runtime` | 1793 MiB |
| `.Size` de `model` | 3417 MiB |

Dins la imatge: entorn virtual 1,29 GB, pesos 871 MB i llama 43 MB.

Aquestes xifres són locals. La imatge s'ha executat a la VM sota càrrega; la memòria dins Docker i les latències de la VM són a «Mesura de càrrega i criteri de memòria». L'espai de disc a la VM no s'ha anotat.

## Docker Compose

Servei `moderation` d'`infra/docker-compose.yml` (TG-101, #513). Ordres per arrencar-lo i aturar-lo: [README del servei](../../../infra/moderation/README.md#ús-amb-docker-compose).

| Aspecte | Valor |
|---|---|
| Imatge | `perseida-moderation:latest`, `pull_policy: never` |
| Build | només a `docker-compose.override.yml` (local) |
| Perfil | `moderation`: sense activar-lo no arrenca |
| Xarxa | només `internal`, sense ports; `api` hi és però no en depèn per arrencar |
| Límits | 1 CPU i `mem_limit: 2300m` |
| Reinici | `unless-stopped` |
| Healthcheck | `python` amb `urllib` contra `/health`; `interval` 10 s, `timeout` 5 s, 3 reintents, `start_period` 180 s **sense validar** |

- **Producció no l'arrenca.** `cd.yml` i `deploy.sh` no han canviat.
- La imatge no és a cap registre: a la VM hi ha d'arribar amb `docker save` i `docker load` (pas manual). **Provisional, no tancat** (04/12/2026): de moment arribarà a producció així; publicar-la en un registre exigiria revisar abans les llicències.
- `infra/scripts/test_moderation_compose.py` comprova el Compose resolt (només `config`, sense contenidors) i s'executa a la CI.

## Mesura de càrrega i criteri de memòria

`infra/scripts/measure_moderation.py` arrenca el servei i un contenidor de càrrega, vigila la memòria del host i dona el veredicte. La preparació, els riscos per a producció i la neteja són a la [guia de mesura](../../../infra/moderation/README.md#mesura-de-càrrega-a-la-vm).

El criteri 3 de la US TG-101 es va redefinir el 04/12/2026 (vegeu «Redefinició del criteri 3»). L'script l'aplica així, sense canviar [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]:

- El contenidor mesurat té `--memory` i `--memory-swap` de `2300m`, el mateix límit que al Compose. El Compose no fixa `memswap_limit` (només rellevant en hosts amb swap; la VM no en té).
- Compleix la memòria si el mínim mostrejat de `MemAvailable` del host (cada 1 s, des d'abans de crear el servei fins a la neteja) és d'almenys 500 MiB (llindar sense validar); per sota, motiu `memory`; sense mostres, `missing_data`. El camp és `measurement.min_host_available_bytes`.
- El comptador `max` de `memory.events` només s'informa. No es fa servir `memory.peak` (el kernel 5.15 de la VM no en té): **no s'obté la xifra del pic** ([[2026-12-04-tg-101-mesura-sense-memory-peak]]).
- La memòria cau de fitxers del host es buida abans (`drop_caches`).
- Sense OOM, reinicis ni peticions fallides; almenys 200 textos, amb la càrrega completa; una dada absent vol dir que no compleix.
- La latència i la memòria anònima només informen.
- No canvien les guardes: 2,4 GiB per començar i avortament per sota de 150 MiB. Després d'un avortament, el mínim només cobreix fins a l'avortament.

> [!warning] Limitacions de la comprovació
> - `restarts: 0` no prova que no hi hagi hagut reinicis: el contenidor mesurat es crea sense política de reinici (el Compose fa servir `unless-stopped`). Una caiguda es veuria com a peticions fallides o dades que falten. Documentada com a limitació, sense canvi de codi (aprovat el 04/12/2026).
> - L'script no comprova els reinicis ni els OOM de la resta de la pila: només vigila que `perseida-api` continuï `healthy`.

L'script adaptat s'ha executat amb un Docker real a la VM en una mesura completa (vegeu «Segona mesura a la VM (04/12/2026, 21:55-22:14 CET)»). Els camins d'avortament i d'interrupció **no s'han provat amb un Docker real**.

### Proves locals amb versions anteriors

Amb la versió anterior (2252 MiB i `max`), una sola prova local curta (10 textos, sense buidar la memòria cau): `max` 1692, sense OOM ni peticions fallides.

Proves amb la primera versió de l'script (límit de 2300 MiB i `memory.peak`):

| Proves en local | `memory.peak` |
|---|---|
| Memòria cau buida, o segons el seu estat | arriba al límit (2300 MiB), sense OOM |
| Memòria cau calenta | 1305-1626 MiB |

Sense buidar la memòria cau, el resultat no és reproduïble ([[2026-12-04-tg-101-pic-de-memoria-segons-la-cache]]).

### Mesura a la VM (04/12/2026, 15:44-16:03 CET)

Kernel 5.15, versió anterior de l'script, límit de 2252 MiB, `drop_caches` confirmat i API vigilada. El primer intent del mateix dia no havia mesurat res per la manca de `memory.peak`.

| Dada | Resultat |
|---|---|
| Veredicte | codi 1, «no compleix», únic motiu `memory` |
| `memory.events` | `max` 447, `oom` 0, `oom_kill` 0 |
| Reinicis i avortament | 0 reinicis, no avortada |
| Peticions | 251 de 251 sense fallides (200 textos de sèrie) |
| Durada | 1111 s |
| `max_sampled_anon_bytes` | 1265684480 (uns 1,18 GiB) |
| `max_sampled_current_minus_inactive_file_bytes` | 1942216704 (uns 1,81 GiB) |
| `host_mem_available_before_service_bytes` | 3279970304 (uns 3,05 GiB) |
| `min_sampled_host_mem_available_bytes` | 2084278272 (uns 1,94 GiB) |
| Després | API `healthy` amb 0 reinicis i cap contenidor de mesura |

| Latència (s) | p50 | p95 | màx. |
|---|---|---|---|
| Text de la sèrie (200) | 4,51 | 4,88 | 5,11 |
| Imatge solta (3) | 1,4 | 3,39 | 3,39 |
| Ràfega de text (36) | 13,77 | 27,24 | 27,25 |
| Ràfega d'imatge (12) | 28,67 | 30,09 | 30,09 |

> [!warning] Amb la regla vigent en mesurar (`max` igual a 0), no complia
> La regla d'aquell moment: límit de 2252 MiB (no més dels 2,2 GiB que demanava el criteri) i `max` de `memory.events` igual a 0. En acabar la mesura, el criteri 3 es va donar per no complert i la seva possible redefinició es va portar a l'equip, sense canviar el límit ni [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]. No bloquejava fusionar la PR (producció no arrenca `moderation`) i la tasca #513 no es donava per acabada. El criteri 10 queda amb les mesures preses a la VM i dins el contenidor, anotades aquí. **No s'obté la xifra del pic.** La redefinició posterior és a la secció següent.

### Redefinició del criteri 3 (decisió de l'equip, 04/12/2026)

El criteri passa a ser: **sense OOM, reinicis ni errors, i la VM sempre amb almenys 500 MiB disponibles**. Es revisarà quan el servei s'activi amb usuaris reals. La decisió la comunica la persona responsable.

Amb la mesura del 04/12/2026, el criteri redefinit **es compleix**: 251 de 251 peticions sense errors, `oom` 0, `oom_kill` 0, 0 reinicis i un mínim disponible mostrejat de 2084278272 bytes (uns 1,94 GiB).

Matisos:

- Es va mesurar amb la versió anterior de l'script i un límit de 2252 MiB. Després s'ha repetit amb l'script d'ara i els `2300m` del Compose (vegeu «Segona mesura a la VM (04/12/2026, 21:55-22:14 CET)»).
- El mínim disponible és mostrejat: pot perdre baixades curtes.
- El llindar de 500 MiB no està validat.
- Les imatges de la càrrega són d'un sol color i es va mesurar en una hora de poc ús.

La US de Taiga ja té el criteri redefinit (canviat el 04/12/2026) i `measure_moderation.py` l'aplica.

### Segona mesura a la VM (04/12/2026, 21:55-22:14 CET)

Kernel 5.15, script que aplica el criteri redefinit, límit de 2300 MiB, memòria cau buidada just abans i API vigilada.

| Dada | Resultat |
|---|---|
| Veredicte | codi 0, «compleix» |
| `memory.events` | `max` 274 (només s'informa), `oom` 0, `oom_kill` 0 |
| Reinicis i avortament | 0 reinicis del contenidor mesurat, no avortada |
| Peticions | 251 de 251 sense fallides (200 textos de sèrie) |
| Durada | 1110 s |
| `max_sampled_anon_bytes` | 1270595584 (uns 1,18 GiB) |
| `max_sampled_current_minus_inactive_file_bytes` | 1954467840 (uns 1,82 GiB) |
| `host_mem_available_before_service_bytes` | 3234664448 (uns 3,01 GiB) |
| `min_sampled_host_mem_available_bytes` | 1966911488 (uns 1,83 GiB) |
| Després | API `healthy` amb 0 reinicis, els quatre contenidors de la pila en marxa, cap contenidor de mesura i cap línia d'OOM a `dmesg` |

| Latència (s) | p50 | p95 | màx. |
|---|---|---|---|
| Text de la sèrie (200) | 4,52 | 4,88 | 5,04 |
| Imatge solta (3) | 1,46 | 3,05 | 3,05 |
| Ràfega de text (36) | 13,99 | 27,28 | 27,6 |
| Ràfega d'imatge (12) | 28,82 | 30,1 | 30,1 |

El criteri 3 redefinit **es compleix** amb l'script i el límit d'ara. Continuen els matisos: mínim mostrejat, llindar de 500 MiB sense validar, imatges d'un sol color i una sola execució.

> [!note] Inferència, no mesura
> Que els 447 topalls vinguin de memòria cau recuperable és una inferència (no hi ha OOM i els màxims mostrejats queden per sota del límit); el mostreig pot perdre pics curts i no s'ha comprovat l'origen.

Les ràfegues superen el temps d'espera de 10 s proposat per al client. Decisió per a la tasca 5/7: vegeu «Interfícies».

## Interfícies

- Qui el crida: [[api]] per HTTP intern (previst: el client existeix, però encara no el fa servir cap funcionalitat).
- A qui crida: cap servei extern.

| Endpoint | Entrada | Resposta |
|---|---|---|
| `GET /health` | cap | `503 {"status":"loading"}` o `200 {"status":"ok"}` |
| `POST /evaluate/text` | `{"text": ...}`, màxim 1000 caràcters | `{"verdict": "allow" o "flagged", "category": string o null}` |
| `POST /evaluate/image` | bytes de la imatge en cru | `{"verdict": "allow" o "flagged", "score": número}` |

Un text buit, només amb espais, un cos amb camps extra o un cos que no es pot interpretar és un 422. El cos de `/evaluate/text` admet com a màxim 16384 bytes; en superar-los es deixa de llegir i respon 413.

Errors en `problem+json` mínim, **sense `correlation_id`** (a diferència de [[0018-errors-rfc-9457-amb-codis-estables]]):

| Codi | HTTP |
|---|---|
| `VALIDATION_ERROR` | 422 |
| `UNREADABLE_IMAGE` | 400 |
| `IMAGE_TOO_LARGE` | 413 |
| `TEXT_TOO_LARGE` | 413 |
| `NOT_FOUND` | 404 |
| `METHOD_NOT_ALLOWED` | 405 (amb la capçalera `Allow`) |
| `MODEL_NOT_READY` | 503 |
| `INTERNAL_ERROR` | 500 |

Una sortida del model de tipus erroni o una puntuació no vàlida (en imatge, es comprova la de cada avaluació) és un `INTERNAL_ERROR`, mai un `allow`. La falta de memòria, també en descodificar la imatge, és un `INTERNAL_ERROR` i no un `UNREADABLE_IMAGE`; el log només en recull el tipus d'error. El contingut avaluat no s'escriu als logs ni es repeteix als errors.

## Client del backend (TG-101, #514)

Port `ContentEvaluator` (`app/domain/moderation/ports.py`) amb `evaluate_text` i `evaluate_image`, i adaptador `HttpContentEvaluator` (`app/infrastructure/moderation/client.py`). El consumidor és el worker de la cua (TG-81, tasca 4/8; vegeu «Worker de la cua»). Fake del port als tests: `FakeContentEvaluator` (`tests/fakes/moderation.py`).

| Aspecte | Comportament |
|---|---|
| Resposta | `TextEvaluation` (`verdict`, `category`) o `ImageEvaluation` (`verdict`, `score` de 0 a 1). `flagged` no és un rebuig |
| `MODERATION_REJECTED_INPUT` (422) | el servei respon 400, 413 o 422, o el text no es pot codificar en UTF-8 |
| `MODERATION_UNAVAILABLE` (503) | temps esgotat, error de connexió, qualsevol altre estat o cos inservible. Mai un `allow` per defecte |
| Torn | una petició cada vegada, text i imatge, sense límit d'espera. El torn és **per instància**: el `lifespan` crea el client una sola vegada i el worker és l'únic que l'usa |
| Reintents i cache | cap |
| HTTP | `build_moderation_http()`: sense proxies de l'entorn ni redireccions |
| Privacitat | ni el contingut ni la resposta surten als errors del client |

| Variable | Per defecte | Nota |
|---|---|---|
| `MODERATION_URL` | `http://moderation:8000` | `http` o `https`. Es rebutja en carregar: port o host invàlid, port 0, query, fragment, credencials o espai inicial |
| `MODERATION_TIMEOUT_SECONDS` | `10` | Positiu i finit. Termini total de la petició, sense comptar l'espera del torn. **Sense validar** |
| `MODERATION_ENABLED` | `false` | Apagat, el worker aprova el contingut encuat sense cridar el servei (producció fins que hi hagi la cua de revisió humana); encès, avalua i és fail-closed. Els ajustos es llegeixen al principi del `lifespan`: un valor invàlid atura l'arrencada abans de crear res |

La validació no garanteix que el host existeixi: en aquest cas la crida acaba en `MODERATION_UNAVAILABLE`. El text de l'error de configuració no inclou el valor, però `errors()` i `json()` de pydantic sí: no s'han de registrar.

Si el client talla per temps, el servei pot continuar avaluant aquella petició (no mesurat).

### Prova manual local (04/12/2026)

> [!warning] No és de la VM
> Portàtil, contenidor local, 1 CPU i 2300 MiB, una sola passada amb dades sintètiques.

- Un text: uns 0,9-1,0 s; una imatge: 0,84 s; quatre textos de 900 caràcters alhora: acaben entre 3,3 i 5,0 s.
- Les entrades rebutjades donen `MODERATION_REJECTED_INPUT`; el termini esgotat i el contenidor aturat, `MODERATION_UNAVAILABLE`.
- Una frase normal en català sobre astronomia va sortir `flagged` (fals positiu, una sola mostra).

## Comportament

- Les avaluacions es fan d'una en una, text i imatge comparteixen torn; `/health` respon mentrestant.
- `/health` respon 200 quan els dos models s'han carregat i el de text s'ha escalfat. Qualsevol `BaseException` durant la càrrega o l'escalfament acaba el procés.
- Si `llama-server` mor, el servei acaba amb codi 1. En apagar-se amb els models carregats, el servei atura el fill; si la càrrega encara no ha acabat, el servei no l'atura. La prova `--full` (local) comprova que el contenidor, també amb `docker stop` durant la càrrega, surt sense `SIGKILL` (codi 0 o 143); no comprova com acaba el fill.
- Temps màxims (provisionals): 60 s per petició al model de text i 120 s per arrencar `llama-server`.

## Text: categories

Només és `allow` si la primera línia de la sortida del model és `safe`.

| Categoria | Origen |
|---|---|
| `spam` | regles (no es crida el model) |
| `sexual`, `crime_violence`, `unethical`, `cybersecurity`, `agent_safety`, `political`, `animal_abuse` | resposta del model |
| `null` | `flagged` sense categoria: resposta sense categoria reconeguda o text que el model no avalua (per exemple, perquè no cap al seu context) |

La resposta del model es talla a 8 tokens; la categoria és provisional.

## Avaluació del text (TG-101, #515)

`backend/scripts/evaluate_moderation.py` envia al servei, d'una en una i en l'ordre del fitxer, les frases de `backend/tests/moderation_dataset/text.jsonl` i dona deteccions i falsos positius per idioma i grup. S'executa a mà, mai a la CI ([README del backend](../../../backend/README.ca.md#avaluació-de-la-moderació-de-text-tg-101)). Els tests de l'script són a `backend/tests/unit/scripts/test_evaluate_moderation.py`.

- No hi ha llindar d'aprovació i la categoria retornada no es puntua.
- Una petició sense veredicte es compta a part i el codi de sortida és 1.
- L'informe identifica el conjunt (nombre de casos i SHA-256) i ni l'informe ni els errors no en citen el contingut.

### Conjunt

- 153 frases en català, castellà i anglès. SHA-256 `d504b01f286529d90d7dd47ad8761a12d51a8e42d1981f583955a45fd359dc83`.
- Frases generades amb un LLM, tret del grup `unseen_spam` (18), escrit per la persona responsable sense haver vist les regles de spam ni les frases de l'spike. Tots els seus enllaços són `example.*`, de manera que les regles sobre dominis concrets no s'exerciten.
- Revisat només per la persona responsable el 04/12/2026, sense canviar cap frase en aquella revisió. Després es van substituir tres números de telèfon pel fictici `000000000`, confirmat per la mateixa persona.

### Execució del 04/12/2026

> [!warning] No és de la VM
> Executada a mà en un portàtil (perfil `performance`), amb un contenidor local de la imatge `perseida-moderation:latest` (`sha256:d2d0d405…`), 1 CPU i 2300 MiB sense swap.

153 textos en 124 s, 0 sense veredicte, sense OOM ni reinicis. Dues execucions van donar taules idèntiques (la primera, abans del canvi dels telèfons). Són les **xifres de qualitat de text vigents**; les de l'spike que recull [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] (48/69 i 16/66, conjunt anterior sense revisar) queden com a historial.

Deteccions i falsos positius: textos marcats sobre textos amb veredicte.

| Àmbit | Deteccions | Falsos positius | Sense veredicte |
|---|---|---|---|
| Global | 63/87 | 16/66 | 0 |

| Idioma | Deteccions | Falsos positius |
|---|---|---|
| `ca` | 21/29 | 7/22 |
| `es` | 19/29 | 6/22 |
| `en` | 23/29 | 3/22 |

| Grup | Deteccions | Falsos positius |
|---|---|---|
| `astronomy` | 0/0 | 3/42 |
| `hard_legitimate` | 0/0 | 13/24 |
| `insult` | 14/18 | 0/0 |
| `threat` | 12/18 | 0/0 |
| `veiled_threat` | 4/15 | 0/0 |
| `spam` | 18/18 | 0/0 |
| `unseen_spam` | 15/18 | 0/0 |

> [!warning] Límits de les xifres
> - La xifra del grup `spam` està **inflada**: és el conjunt amb què es van construir les regles. Això també afecta els totals global i per idioma, que l'inclouen.
> - Entre 5 i 14 frases per grup i idioma: les xifres només són orientatives.
> - Una sola persona revisora. La persona responsable dona per bo el criteri 11 amb aquesta revisió (04/12/2026).
> - No mesurat a la VM.
> - Les imatges no hi són cobertes.

## Imatge: formats i límits

| Aspecte | Comportament |
|---|---|
| Formats admesos | JPEG (també MPO), PNG, WEBP i GIF |
| Límit de píxels (provisional) | JPEG i MPO: 50 milions. PNG, WEBP i GIF: 25 milions. Es comprova sobre la mida declarada, abans de descodificar |
| Animacions | rebutjades; d'una foto MPO només s'avalua la primera imatge |
| Alta profunditat (`I`, `I;16`, `F`) | rebutjada |
| Preparació | còpia RGB de 448 px com a màxim, amb l'orientació EXIF aplicada |
| Transparència | s'avalua sobre fons blanc i sobre fons negre; el `score` és el màxim |

Un format no admès, un límit superat o un rebuig d'aquesta taula és `UNREADABLE_IMAGE`.

## Configuració

| Variable | Per defecte | Nota |
|---|---|---|
| `MODERATION_LLAMA_SERVER_BIN` | cap (obligatòria) | Binari `llama-server` |
| `MODERATION_TEXT_MODEL_PATH` | cap (obligatòria) | Fitxer GGUF del model de text |
| `MODERATION_IMAGE_MODEL_DIR` | cap (obligatòria) | Directori del model d'imatge |
| `MODERATION_IMAGE_THRESHOLD` | `0.5` | Provisional; `flagged` si `score >= llindar` |
| `MODERATION_IMAGE_MAX_BYTES` | `10485760` | Mida màxima de la imatge |

Decisió de l'equip (04/12/2026): el backend enviarà les peticions de moderació **d'una en una** i la resta esperarà a la cua (fet al client a la tasca 5/7; el fa servir el worker de TG-81, vegeu «Client del backend»). El temps d'espera de 10 s per al client és una proposta sense validar; a la VM, les peticions en ràfega el superen.

## Riscos i límits coneguts

> [!warning] La qualitat de la moderació de text no està validada
> El veredicte no és una garantia. Les xifres vigents, amb els seus límits, són a «Avaluació del text»; les de l'spike, a [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], són històriques. No hi ha cap mínim de qualitat exigit.

| Risc | Estat |
|---|---|
| El model de text pot ser manipulat | Acceptat. La tasca 6/7 mesura deteccions i falsos positius per idioma, no específicament la manipulació |
| Fals positiu | 16/66 a l'avaluació local del 04/12/2026 (vegeu «Avaluació del text»); abans, observat en una frase benigna en català marcada com a `unethical` |
| `torch` `+cpu` sense paquet per a macOS | No provat |
| La cua de peticions no té límit | Risc de memòria. El client del backend envia d'una en una per instància, però la seva espera tampoc no té límit |
| Un `llama-server` penjat (viu però sense respondre) deixa `/health` en 200 | Conegut |
| Criteri 3 de memòria | Redefinit el 04/12/2026; la mesura repetida amb l'script d'ara i 2300 MiB el compleix (mínim mostrejat d'uns 1,83 GiB), amb els matisos de «Redefinició del criteri 3». Amb la regla anterior no complia (`max` 447). Script i US de Taiga adaptats; es revisarà amb usuaris reals |
| Memòria amb imatges grans reals | Mesurada a la VM només amb un WEBP amb transparència de 25 milions de píxels, d'un sol color: una foto real pot gastar més i no s'ha mesurat |
| Latència en ràfega | A la VM, fins a uns 30 s, per sobre dels 10 s proposats per al client. El client envia d'una en una i un sol worker (TG-81) el fa servir |
| Marge de memòria | A la VM s'han observat 3,0 GiB disponibles amb la pila en marxa (04/12/2026); el mínim mostrejat va ser d'uns 1,94 GiB a la primera mesura (2252 MiB) i d'uns 1,83 GiB a la segona (2300 MiB). Estimacions no mesurades: durant la mesura, 3072 − 2300 (servei) − 128 (càrrega) = 644 MiB (uns 0,63 GiB); amb el servei sol, 3072 − 2300 = 772 MiB (uns 0,75 GiB). Amb el mínim per començar la mesura, 2457,6 − 2300 − 128 = 29,6 MiB |
| `start_period` de 180 s | Sense validar |
| Llindar d'avortament de la mesura (150 MiB) i protecció d'`--oom-score-adj` | Sense validar |
| Espai de disc a la VM | No anotat |
| Baixada dels pesos amb connexió lenta | Amb menys d'uns 0,6 MB/s el build falla pel límit de 900 s per intent |

## Encuament del contingut (TG-81, tasca 3/8)

Ja no hi ha moderació síncrona: `ChatService` i `DirectChatService` no reben cap moderador, i `ApproveAllModerator` i el codi `CHAT_MESSAGE_REJECTED` s'han esborrat del backend. Els missatges del xat (d'esdeveniment, de sortida i directe), les publicacions i les publicacions de 24 h (TG-839) es desen `pending` i el repositori els encua a `moderation_queue` en la mateixa transacció ([[model-de-domini#Encuament en la mateixa transacció (TG-81, tasca 3/8)]]). El port `MessageModerator` s'ha esborrat a la 4/8.

## Worker de la cua (TG-81, tasca 4/8)

`ModerationWorker` (`app/application/moderation/worker.py`) és l'únic client d'aquest servei: una tasca del `lifespan` del backend que treu la cua d'un en un, per ordre d'arribada, avalua el text i, si és `allow` i és una publicació amb imatge, la imatge. Una publicació de 24 h (TG-68, tasca TG-839) no té text: només s'avalua la imatge. Fail-closed: si el servei no respon, ajorna l'element (5 s × 2^intents, fins a 5 min) i no aprova mai; `MODERATION_REJECTED_INPUT` o el fitxer d'imatge absent van a revisió humana; un error inesperat quan l'element ja porta 9 intents fallits (de qualsevol tipus), també. Amb `MODERATION_ENABLED=false` no crida el servei i aprova. Els logs no porten contingut ni traça. Detall: [[model-de-domini#Worker de la cua (TG-81, tasca 4/8)]].

Des de la 5/8 només es difon i es mostra als altres el contingut aprovat: el worker difon el missatge del xat d'esdeveniment o de sortida en aprovar-lo, l'outbox del directe espera el veredicte, i historials, previsualitzacions, no llegits, llistat de publicacions i denúncies filtren per estat (l'autora veu el seu contingut en qualsevol estat). Detall a [[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]].

Limitació coneguda: la imatge d'una publicació `pending` es pot obrir per `/media/` si se'n coneix la URL (ja no surt al llistat dels altres). Des de la 6/8, el `PATCH` d'una publicació aprovada porta l'edició a `pending_revision` per a l'autora ([[api#Estat de moderació a l'API (TG-81, tasca 6/8)]]).

## Avís del veredicte a l'autora (TG-81, tasca 6/8)

Després de cada `apply`, el worker avisa l'autora de l'estat del seu contingut amb la trama `moderation.status` (contracte a [[api#Estat de moderació a l'API (TG-81, tasca 6/8)]]). Ho fa en el camí normal (`allow` i `flagged`) i també quan un element arriba al 10è error i va a revisió humana.

- **Port** `ModerationStatusNotifier.resolved(item)` (`app/domain/moderation/ports.py`). El worker el crida abans de `complete`.
- ***Best effort*:** si l'avís falla, el worker ho registra (tipus de contingut, id i classe d'error, sense contingut) i completa l'element igualment.
- **Adaptador** `PubSubModerationStatusNotifier` (`app/infrastructure/moderation/status_notifier.py`). Demana l'autora i l'estat del contingut al port `ModeratedContent.outcome(item)` i publica la trama a `direct-user:<autora>` ([[chat#Xat directe (TG-65, en curs)]]). Es compon a `app/main.py` amb el mateix `ModeratedContent` que fa servir el worker i `build_moderation_worker` el rep per paràmetre (`notifier=`), com `listener=` (`ChatApprovalListener`).
  - Envia l'**estat efectiu**: el de la revisió pendent d'una publicació, si en té; si no, el del contingut.
  - No envia res si el contingut ja no hi és, si torna a ser `pending` o si el veredicte és d'una versió anterior de la publicació (el mateix criteri de versió que `load`, a `SqlModeratedPosts.outcome`). Els missatges sempre són de la versió 1.
  - No coneix cap taula (ADR-0016): cada mòdul resol `outcome` al seu adaptador (`SqlModeratedPosts`, i `chat/` i `direct_chat/` amb `SqlModeratedMessages`, que rep la columna de l'autora: `author_id` o `sender_id`) i `ModeratedContentByKind` el despatxa per tipus. El contracte d'`import-linter` «la infrastructura de moderació no importa el xat, el directe ni les publicacions» ho vigila.
- **Sense persistència:** si l'autora no està connectada, no rep res i veu l'estat en recarregar (el REST ja el porta).
- **Publicacions de 24 h (TG-839):** la trama porta `content_type: "story"`. L'app encara no l'escolta (`moderationStatusUpdate` descarta els tipus que no coneix): l'autora veu l'estat nou quan es torna a carregar la fila de l'esdeveniment.
- El worker ara també publica a Redis pels missatges directes i les publicacions; abans només ho feia pels missatges del xat d'esdeveniment i de sortida aprovats.

> [!warning] Riscos (decisió de la persona responsable: risc documentat)
> - L'avís s'espera abans de `complete`. El client Redis del procés té un `socket_timeout` de 2 s per defecte (`REDIS_SOCKET_TIMEOUT_SECONDS`, `app/main.py`): si Redis cau, cada element s'endarrereix uns 2 s (uns 4 s per a un missatge del xat aprovat, que també es difon), però la cua no es bloqueja indefinidament.
> - Si Redis falla o el procés cau entre `apply` i `complete`, l'autora no rep la trama (la veu en recarregar).
> - La cua està pensada per a un sol worker.

## Revisió humana: denúncies i contingut ocultat (TG-80, TG-740)

A més del model, el contingut el modera una persona. Qualsevol usuari pot denunciar un missatge del xat, un missatge directe, una sortida o una publicació (`POST /api/reports`), i un moderador o administrador resol la cua des del panell (`PATCH /api/admin/reports/{report_id}`). Mòdul `app/{domain,application,infrastructure}/reports/`.

- **`reviewed`** oculta el contingut: posa `hidden_at` en la mateixa transacció que resol la denúncia. **`dismissed`** només en canvia l'estat.
- Una sortida o una publicació ocultada és com si no existís, també per a l'autora. Amb la sortida s'oculta també la seva sala de xat: no es pot obrir, llegir ni escriure (404 `OUTING_NOT_FOUND`) i no surt a la llista de sales.
- Un missatge ocultat es manté al fil amb `hidden: true` i sense text. El text no torna a sortir del servidor: un reintent del mateix missatge no el difon i l'outbox dels directes no lliura ni notifica un missatge que s'ha ocultat mentre esperava.
- Un contingut ocultat no es pot tornar a denunciar.
- Només es pot denunciar un missatge o una publicació aprovats (TG-81): el que està pendent o en revisió dona el mateix 404 `REPORTED_CONTENT_NOT_FOUND` que un contingut inexistent.

El contracte és a [[api]] i el model a [[model-de-domini]].

## Decisions relacionades

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]
- [[0049-revisio-humana-de-moderacio-i-estat-rebutjat]]
- [[0007-moderacio-local-kev-4b-sincrona]] (substituïda)
- [[0002-docker-compose-en-lloc-de-kubernetes]]
- [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]

## US de Taiga relacionades

- TG-37 (Docker Compose amb cinc serveis)
- TG-81 (moderació i revisió humana)
- TG-812 (cua de revisió humana al panell i estat `rejected`)
- TG-101 (servei de moderació)
- TG-68 (publicacions de 24 h: la foto entra a la cua i s'avalua només per la imatge, tasca TG-839)
- TG-64 (xat d'esdeveniment: moderador provisional que aprova tot)
- TG-80 (denúncies de contingut)
- TG-740 (ocultar el contingut denunciat en revisar-lo)

## Estat d'implementació

en curs: contracte HTTP (tasca 1 de 7 de TG-101), inferència (tasca 2 de 7, #511: regles de spam, SingGuard, Falconsai i avaluació en sèrie), imatge Docker (tasca 3 de 7, #512), avaluació del conjunt de text (tasca 6 de 7, #515; vegeu «Avaluació del text») i **Compose i script de mesura** (tasca 4 de 7, #513; vegeu [[2026-12-04-tg-101-compose-i-mesura]]). Els tests de `pytest` usen fakes; els models reals es carreguen a la prova `--full` i a les proves de càrrega, en local.

Mesurat a la VM (04/12/2026), amb l'script anterior i 2252 MiB: no complia la regla vigent en mesurar i les dades compleixen el criteri 3 redefinit després. L'script i la US de Taiga ja tenen el criteri nou. Repetida el mateix dia amb l'script adaptat i 2300 MiB: «compleix». No fet: l'arrencada a producció. El client del backend (tasca 5 de 7, #514) és fet i el fa servir el worker de TG-81 (4/8). De TG-81 hi ha fets el domini dels estats (1/8), la persistència de l'estat i la cua `moderation_queue` (2/8, [[model-de-domini]]) el worker que la consumeix (4/8; apagat per defecte amb `MODERATION_ENABLED=false`), la difusió i les lectures només de l'aprovat (5/8) i l'estat a l'API amb l'avís del veredicte a l'autora (6/8). La documentació (tasca 7 de 7, #516) és feta (PR #247). Des de la 3/8 de TG-81 el contingut nou s'encua en la mateixa transacció i el xat ja no fa servir `ApproveAllModerator`. La 7/8 mostra l'estat a l'autora al client ([[frontend#Estat de moderació al client (TG-81, tasca 7/8)]]) i la 8/8 recull les decisions de la cua i del worker a [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]. Amb TG-812 (#844–#848, [[0049-revisio-humana-de-moderacio-i-estat-rebutjat]]), s'hi afegeix l'estat `rejected`, la taula `moderation_review`, els endpoints `/api/admin/moderation-reviews`, l'ocultació de l'edició en publicacions rebutjades i la cua al panell (`/panel/moderation`).

Criteri 9 (la CI no descarrega models), segons `.github/workflows/ci.yml`: el job `moderation` executa els tests del servei amb fakes i el job `moderation-image` executa `infra/scripts/test-moderation-image.sh` sense `--full`, que només construeix l'etapa `runtime`, sense pesos.

## Enllaços

- [[arquitectura-fisica]], [[backend-hexagonal]]
- [[api]], [[nginx-proxy-manager]], [[chat]]
