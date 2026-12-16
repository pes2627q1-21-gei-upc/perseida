---
titol: "TG-96: el test de la mida de les pujades no podia llegir el fitxer amb el curl de Windows"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-96"]
font: "infra/scripts/test-upload-size.sh, branca feature/TG-96-imatges-backend (03/12/2026)"
fase: roig-inesperat
capa: infra
regressio: "infra/scripts/test-upload-size.sh"
commit: "ba56f015"
llico: cap
etiquetes: [error-testing, infra, nginx-proxy-manager, windows, scripts]
---

# TG-96: el test de la mida de les pujades no podia llegir el fitxer amb el curl de Windows

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En el primer vermell en local (Git Bash), `test-upload-size.sh` sortia amb el codi 26 sense cap missatge, abans de comprovar el 413.

## Causa

`curl -F "image=@$WORK_DIR/image.jpg"` rep un camí `/tmp/...` de Git Bash, i el `curl.exe` de Windows no el sap llegir (26: *read error*). Amb `set -e`, la substitució `$(post_image ...)` aturava el script sense passar per `fail`.

## Correcció

Commit `ba56f015`: el camí del fitxer passa per `host_path` (com els volums de Docker del mateix script), i el `curl` acaba amb `|| true` perquè un error es vegi com a codi HTTP inesperat.

## Test de regressió

El mateix script, en local (Windows) i al job `proxy` de la CI (Linux).

## Lliçó

Cap: els altres scripts del proxy ja fan servir `host_path` per als volums; als fitxers que s'envien amb `curl` també cal.
