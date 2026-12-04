---
titol: "TG-66: Stryker en local no arriba a provar cap mutant (dry run de 27 min i falta de memòria)"
tipus: error-testing
estat: obert
data: "2026-12-04"
us: ["TG-66"]
font: "PR 2 de TG-66, execució de pnpm test:mutation en local (Windows), 04/12/2026"
fase: ci-mutants
capa: frontend
regressio: "cap (eina): el score de la PR el dona la CI"
commit: ""
llico: cap
etiquetes: [error-testing]
---

# Stryker en local no arriba a provar cap mutant

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm test:mutation --base-branch feature/TG-66-1-backend-web` instrumenta 317 mutants i falla amb «Initial test run timed out!». Amb `--dryRunTimeoutMinutes 40` la passada inicial acaba («Ran 2398 tests in 27 minutes and 10 seconds»). Després, amb `concurrency: 4`, la màquina es queda sense memòria abans de provar cap mutant.

## Causa

Abans de provar cap mutant, Stryker fa una passada inicial amb la suite sencera de Jest. A Windows, aquesta passada triga uns 27 min, i el `dryRunTimeoutMinutes` per defecte és de 5. `scripts/run-stryker-diff.mjs` no deixa canviar-lo. A més, quatre processos de Jest amb la suite sencera no caben a la memòria de la màquina.

## Correcció

Encara cap. La skill `implementar-us` ja diu que en local n'hi ha prou amb el recompte de mutants. Després de les revisions, el recompte va pujar a 403 i la PR es va partir: la 2a té 89 mutants (contra `feature/TG-66-1-backend-web`) i la 2b, 317 (contra `feature/TG-66-2a-base`). El score de la PR el dona el job `frontend` de la CI. Raquel no ha decidit si cal una opció a l'script per allargar el `dryRunTimeoutMinutes`.

## Test de regressió

No n'hi ha: és un problema de l'eina. Es comprova a la CI amb el score de la PR 2 de TG-66.

## Lliçó

És la primera vegada que es registra. Mentre no es decideixi res, en local es llegeix el recompte que Stryker escriu en instrumentar i no se n'espera el score.
