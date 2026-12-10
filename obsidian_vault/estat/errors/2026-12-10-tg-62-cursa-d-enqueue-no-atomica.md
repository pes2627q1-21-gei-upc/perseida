---
titol: "TG-62: dos enqueue alhora deixaven dues files del mateix usuari"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Revisió de la PR #289 (10/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/shared/offline (test d'enqueue concurrent amb supersede, 5a9748558)"
commit: "11dd2607a"
llico: skill
etiquetes: [error-testing]
---

# TG-62: dos enqueue alhora deixaven dues files del mateix usuari

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Dos `enqueue` concurrents amb `supersede` esborraven cadascun la fila antiga i inserien la seva: quedaven dues files.

## Causa

Els passos de l'`enqueue` (retirar la no intentada, buscar un crear, inserir) són asíncrons i no atòmics: dos s'hi entrellaçaven.

## Correcció

L'`enqueue` s'encadena en una cadena de promeses, de manera que cada un espera l'anterior; la mutació té l'`scope` `follow:<id>`.

## Test de regressió

frontend/src/shared/offline (test d'enqueue concurrent amb supersede, 5a9748558)

## Lliçó

Tota seqüència llegir-decidir-escriure asíncrona necessita un test concurrent (dos crides sense `await` entre elles) i s'ha de serialitzar. Vegeu també [[2026-12-09-tg-62-segon-toc-al-mateix-tick-envia-dues-peticions]].
