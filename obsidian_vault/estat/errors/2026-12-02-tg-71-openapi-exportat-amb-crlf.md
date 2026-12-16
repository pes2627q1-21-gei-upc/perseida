---
titol: "TG-71: export_openapi escriu openapi.json amb CRLF a Windows"
tipus: error-testing
estat: obert
data: "2026-12-02"
us: ["TG-71"]
font: "Sessió de TG-71 (02/12/2026)"
fase: prova-manual
capa: transversal
regressio: "comprovació amb `git diff --stat` i `git ls-files --eol`"
commit: "0197ae35"
llico: convencio
etiquetes: [error-testing]
---

# TG-71: export_openapi escriu openapi.json amb CRLF a Windows

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de `uv run python -m scripts.export_openapi`, `git diff --stat` mostrava `frontend/openapi/openapi.json` reescrit sencer (unes 12.000 línies) per un endpoint nou de 204 línies; `git ls-files --eol` donava `w/crlf`.

## Causa

Mateixa causa que [[2026-11-30-tg-73-crlf-a-quinze-fitxers]]: a Windows, el script escriu el fitxer amb els salts de línia del sistema (CRLF), i el repositori el té en LF. El test de la còpia de l'OpenAPI compara el contingut JSON i no ho detecta.

## Correcció

Abans del commit es va passar el fitxer a LF (diff final: 204 línies). El script continua igual: corregir-lo (escriure amb `newline="
"`) és fora de l'abast de TG-71.

## Test de regressió

Cap automàtic. Es comprova amb `git diff --stat` i `git ls-files --eol frontend/openapi/openapi.json` (ha de dir `w/lf`).

## Lliçó

La lliçó de [[2026-11-30-tg-73-crlf-a-quinze-fitxers]] (mirar `git diff --stat` abans de comitar) ha funcionat i és la que ho ha detectat. Com que la causa es repeteix, es proposa a l'equip una issue per fer que `export_openapi` escrigui sempre LF, o afegir `frontend/openapi/*.json text eol=lf` a `.gitattributes`.
