---
titol: "TG-944: expectatives desfasades en ampliar els fixtures de locals"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-944"]
font: "Suite Jest de LocationField.test.tsx dins Docker durant el cicle TDD de TG-944"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/outings/components/LocationField.test.tsx (resposta amb diverses recomanacions watch-party sintètiques)"
commit:
llico: cap
etiquetes: [error-testing, frontend, spotwise, fixtures]
---

# TG-944: expectatives desfasades en ampliar els fixtures de locals

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En el primer Jest amb dependències disponibles, dues expectatives de `LocationField.test.tsx` van fallar fora dels casos de pin previstos: una cerca pel nom de bar trobava dues files amb noms semblants i un test antic continuava seleccionant el fixture incomplet que ara s'ha d'excloure.

## Causa

En ampliar els fixtures, es van reanomenar locals sintètics però es va deixar un test usant `unvotedCafe`; a més, un text compartit pel bar i una altra recomanació feia ambigua la cerca accessible del test.

## Correcció

Es va actualitzar el test de selecció perquè utilitzi una recomanació completa i es van distingir els noms sintètics per eliminar l'ambigüitat.

## Test de regressió

`frontend/src/features/outings/components/LocationField.test.tsx` cobreix el llistat de diverses recomanacions completes i exclou els exemples incomplets.

## Lliçó

Cap: cas puntual. Quan es canvien fixtures de respostes, actualitzar també les expectatives de selecció antigues i comprovar que els noms accessibles continuen sent únics.
