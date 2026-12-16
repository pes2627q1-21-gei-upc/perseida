---
titol: "TG-924 · El volum media E2E buit impedia escriure fotografies"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-924"]
font: "Primera arrencada de `docker compose -f infra/docker-compose.e2e.yml up --build --wait gateway` amb el nou volum `e2e_media`"
fase: prova-manual
capa: infra
regressio: "Comprovació manual amb Docker: l'API UID 1001 escriu un JPEG a `/app/media/posts/` i el gateway el retorna a `/media/posts/...` amb HTTP 200"
commit:
llico: cap
etiquetes: [error-testing, e2e, docker, media]
---

# El volum media E2E buit impedia escriure fotografies

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'aixecar per primer cop el Compose E2E amb `e2e_media`, l'API (UID 1001) no podia crear `/app/media/posts`: `PermissionError: [Errno 13] Permission denied`. Per tant, les fotografies pujades no es podien desar al volum compartit.

## Causa

Docker havia creat el volum nominal buit com a `root:root`. El directori `/app/media` de la imatge és de l'usuari `appuser`, però com que era buit no es van copiar fitxers que preservessin aquesta propietat al volum nou.

## Correcció

`media-init` munta el volum E2E i executa `chown 1001:1001 /app/media` com a root abans que l'API arrenqui. L'abast és exclusivament el volum efímer `e2e_media`; la configuració de producció no canvia.

## Test de regressió

No s'ha afegit un test unitaritzat del propietari del volum: la propietat és de Docker i depèn de la creació real del volum. Es comprova amb Compose: `media-init` ha d'acabar amb codi 0, l'API ha de poder escriure un JPEG a `/app/media/posts/`, i `curl -I http://127.0.0.1:8000/media/posts/<fitxer>` ha de retornar `200` i `Content-Type: image/jpeg`. La mateixa comprovació ha passat després de la correcció.

## Lliçó

`cap`: és un comportament concret dels volums buits de Docker; l'entorn E2E ara prepara explícitament la propietat abans d'arrencar l'API i la comprovació d'integració valida l'escriptura real amb UID 1001.
