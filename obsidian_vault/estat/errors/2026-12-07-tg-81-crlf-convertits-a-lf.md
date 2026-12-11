---
titol: "Un script va convertir a LF els CRLF de test_scheduler_lifecycle.py"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, vermell del cicle D (67c1b648)"
fase: roig-inesperat
capa: backend
regressio: "comprovació amb `git diff --stat`"
commit: "67c1b648"
llico: convencio
etiquetes: [error-testing, moderacio, git]
---

# Un script va convertir a LF els CRLF de test_scheduler_lifecycle.py

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En reescriure `tests/integration/test_scheduler_lifecycle.py` amb un script, el diff tocava unes 500 línies en lloc de les poques del canvi.

## Causa

El fitxer és CRLF al repositori, i l'script el va escriure amb LF. És la mateixa família de causa que [[2026-11-30-tg-73-crlf-a-quinze-fitxers]] i [[2026-12-02-tg-71-openapi-exportat-amb-crlf]] (una eina canvia els salts de línia), en sentit contrari.

## Correcció

El subagent va restaurar els CRLF abans del commit; el diff queda en les línies del canvi.

## Test de regressió

No s'automatitza. `git diff --stat` abans de cada commit (un fitxer amb tantes línies tocades com té delata el canvi).

## Lliçó

La lliçó ja és obligatòria a [[gitflow]] (mirar `git diff --stat` i `git diff --check` abans de cada commit) i va funcionar: es va detectar abans del commit. Sense canvi nou.
