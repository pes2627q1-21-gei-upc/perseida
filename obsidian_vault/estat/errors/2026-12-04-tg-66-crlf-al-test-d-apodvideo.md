---
titol: "TG-66: el test d'ApodVideo es va comitar amb CRLF i el lint de la CI falla"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-66"]
font: "CI de la PR #239 (run 47378523208, job frontend, pas Lint), 04/12/2026"
fase: ci-mutants
capa: frontend
regressio: "pnpm lint (prettier/prettier) al job frontend de la CI"
commit: "8e570965"
llico: cap
etiquetes: [error-testing]
---

# El test d'ApodVideo es va comitar amb CRLF

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la PR #239, el pas «Lint (eslint + prettier)» del job `frontend` falla amb 48 errors ``Delete `␍` `` a `frontend/src/features/apod/components/ApodVideo.web.test.tsx`. El fitxer ve de la PR 1 (#238).

## Causa

La còpia de treball d'aquesta màquina té CRLF, però l'índex del repo és LF i `core.autocrlf=false`. En afegir el test del `credentialless` (PR 1), l'script que va conservar els finals de línia de la còpia de treball va deixar el fitxer en CRLF dins del commit. En local, `pnpm lint` falla igualment per CRLF a molts fitxers no tocats, de manera que l'error no es va distingir.

## Correcció

El fitxer s'ha normalitzat a LF amb un fixup del commit del test (ara `8e570965`). Després s'ha fet un rebase de tota la pila sobre `develop` (04/12/2026). Abans de cada commit, s'ha comprovat que cap fitxer del diff no tingui `\r` a l'índex (`git ls-files --eol`).

## Test de regressió

El lint de la CI (`prettier/prettier`).

## Lliçó

És la primera vegada en aquesta US, i no es canvia cap skill. Si es torna a repetir, abans del commit s'ha de comprovar `git ls-files --eol` dels fitxers tocats, i no el `git diff --stat`, que no ho detecta.
