---
titol: "TG-72: SonarQube falla per duplicació en copiar una pantalla germana"
tipus: error-testing
estat: corregit
data: "2026-11-30"
us: ["TG-72"]
font: "CI de les PR #183 i #184 (Quality Gate de SonarQube Cloud, 30/11/2026); revisions de reviewer-arquitectura a les PR 2 i 3"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/events/components/LocationGate.test.tsx i frontend/src/shared/ui/StatefulGlassList.test.tsx"
commit: "1ee5762a, 1c5196bb, 884009bd"
llico: cap
etiquetes: [error-testing, frontend, duplicacio]
---

# La pantalla i la llista de zones eren còpies de les de punts de trobada i el Quality Gate va fallar

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La PR 2 (#183) va fallar el Quality Gate de SonarQube amb una duplicació del codi nou del 4,3 % (límit 3 %), per `ZonesScreen` ≈ `MeetingPointsScreen`. Un cop arreglada, la PR 3 (#184) va fallar amb un 6,0 %, per `ZoneList` ≈ `MeetingPointList`. Els tests, els tipus i el job `frontend` passaven.

## Causa

La feature nova es va escriure copiant el patró d'una pantalla germana. Els revisors ja ho van assenyalar (MITJANA) i es va decidir deixar la duplicació per a una tasca posterior, sense saber que el Quality Gate la bloquejava. Sonar només ho veu un cop oberta la PR.

## Correcció

S'extreuen peces compartides amb els tests en vermell abans: `LocationGate` i `useGoBack` (PR 2) i `StatefulGlassList` (PR 3), i les dues pantalles i llistes s'hi migren sense tocar els seus tests.

## Test de regressió

`LocationGate.test.tsx`, `useGoBack.test.tsx` i `StatefulGlassList.test.tsx`, a més dels tests existents de les quatre peces migrades.

## Lliçó

Proposada, encara no aplicada: quan una feature nova copia una pantalla o llista germana, cal extreure la peça comuna a la mateixa PR, perquè SonarQube bloqueja la fusió amb més d'un 3 % de duplicació del codi nou. S'hauria d'afegir a la skill `frontend-pagina` o a [[qualitat]]; la persona decideix on.
