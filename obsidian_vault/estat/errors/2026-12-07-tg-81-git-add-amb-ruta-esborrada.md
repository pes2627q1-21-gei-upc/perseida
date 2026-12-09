---
titol: "Un git add amb una ruta ja esborrada va deixar un commit incomplet"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#709); branca feature/TG-81-moderation-enqueue, verd del cicle C (commit esmenat abans de pujar-lo; l'esmenat és 90b8c87b)"
fase: prova-manual
capa: backend
regressio: ""
commit: "90b8c87b"
llico: cap
etiquetes: [error-testing, moderacio, git]
---

# Un git add amb una ruta ja esborrada va deixar un commit incomplet

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En verificar el commit `feat:` del cicle C amb `git show --stat`, només contenia l'esborrat de `backend/app/infrastructure/chat/moderator.py`. Els altres 6 fitxers del verd continuaven modificats i sense afegir.

## Causa

L'ordre `git add` que l'agent va donar a la persona incloïa `moderator.py`, que ja s'havia esborrat amb `git rm`. Git va avortar tot l'`add` per aquesta ruta (`pathspec did not match`), i el `git commit` es va fer només amb el que ja hi havia a l'índex.

## Correcció

`git add` dels 6 fitxers i `git commit --amend --no-edit`; la branca no estava pujada. El commit ara és `90b8c87b`, amb 7 fitxers.

## Test de regressió

No es pot automatitzar: és una ordre de git. Es comprova a mà verificant cada commit amb `git show --stat` abans de continuar, cosa que el flux ja fa.

## Lliçó

Cap canvi de skill: el procediment ja demana `git add` de rutes concretes que existeixin i verificar el commit, i la verificació va detectar l'error abans de la pujada. En generar l'ordre, les rutes esborrades amb `git rm` no hi van, perquè ja són a l'índex.
