---
titol: "La cache de lectura es perdia de memòria als 5 minuts"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-66", "TG-793"]
font: "Verificació de la PR 5a de TG-66 abans d'apilar la 5b"
fase: review
capa: frontend
regressio: "frontend/src/shared/api/queryClient.test.ts"
commit: dcb58565
llico: cap
etiquetes: [error-testing, offline, cache]
---

# La cache de lectura es perdia de memòria als 5 minuts

## Símptoma

Una consulta de la llista blanca sense cap pantalla observant-la desapareixia de memòria als 5 minuts, també les restaurades de SQLite. Sense connexió, la pantalla quedava buida encara que les dades fossin a la base (criteri 6 de TG-66).

## Causa

El `gcTime` per defecte de TanStack Query. La restauració només es fa en arrencar, així que res no tornava a llegir la fila.

## Correcció

`shared/api/queryClient.ts` posa `gcTime: Infinity` a cada prefix de `PERSISTED_PREFIXES`.

## Test de regressió

`frontend/src/shared/api/queryClient.test.ts`.

## Lliçó

Cap canvi a skills. Els tests de la 5a provaven l'anada i tornada a la base, però no el temps que les dades viuen a memòria.
