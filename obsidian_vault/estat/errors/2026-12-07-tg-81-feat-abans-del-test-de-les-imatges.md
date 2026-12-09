---
titol: "Un feat: es va comitar abans del test: de les imatges"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, cicle B"
fase: prova-manual
capa: backend
regressio: ""
commit: "5d941d5e"
llico: cap
etiquetes: [error-testing, moderacio, git]
---

# Un feat: es va comitar abans del test: de les imatges

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En verificar l'historial del cicle B, el commit `feat:` del worker anava abans del `test:` de `LocalImageStore.read`, i aquest `test:` no existia: els tests eren dins del `feat:`.

## Causa

Les ordres dels dos commits (`test:` de les imatges i `feat:`) es van donar a la persona en un sol bloc. El primer commit no es va arribar a fer i el segon es va endur tots els fitxers de l'índex.

## Correcció

La branca no estava pujada: `git reset --soft HEAD~1` i dos commits en ordre, `2d484c3b` (`test:`) i `5d941d5e` (`feat:`).

## Test de regressió

No es pot automatitzar: és l'ordre dels commits. Es comprova a mà amb `git log --oneline` i `git show --stat` després de cada commit, abans de donar el següent.

## Lliçó

Un bloc d'ordres per commit, i verificar cada commit abans de donar el següent. Ja s'aplica a la resta de la tasca (verds i refactor de la review). Primer cas d'aquesta causa; no és la mateixa que [[2026-12-07-tg-81-git-add-amb-ruta-esborrada]] (allà era una ruta esborrada a `git add`), així que no cal canviar cap skill.
