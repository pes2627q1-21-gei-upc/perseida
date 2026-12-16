---
titol: "TG-644: el test de l'error de la pàgina següent esgotava el temps abans de veure l'alerta"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-644"]
font: "Escriptura del test en vermell (subagent qa-tester), 01/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/outings/components/OutingsScreen.test.tsx (failNextPage amb timeout de 5000 ms)"
commit: "deedeac4"
llico: cap
etiquetes: [error-testing]
---

# TG-644: el test de l'error de la pàgina següent esgotava el temps abans de veure l'alerta

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'un 503 a la pàgina següent, `findByRole('alert')` esgotava l'espera d'1 s, tot i que l'alerta acabava apareixent (el volcat del DOM la mostrava).

## Causa

`useOutings` reintenta una vegada els errors transitoris (`retryOnceIfTransient`), de manera que l'error no arriba fins que falla també el segon intent. El temps per defecte de `findBy*` era massa curt per a aquest camí.

## Correcció

El helper `failNextPage` espera l'alerta amb `{ timeout: 5000 }`. No es va tocar el reintent del hook.

## Test de regressió

`OutingsScreen.test.tsx`: els tests de «l'error en carregar la pàgina següent», que passen sense inestabilitat.

## Lliçó

Cap canvi: és un cas aïllat. Un test d'un error transitori ha de comptar el reintent del hook; també es podria aturar el `retry` al test, com es va valorar.
