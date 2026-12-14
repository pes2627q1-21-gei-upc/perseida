---
titol: "TG-866: Sonar detecta un valor per defecte inabastable"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Quality Gate de la PR #312"
fase: ci-mutants
capa: frontend
regressio: "Tests de EventSheet i cobertura del diff a Sonar"
commit: ""
llico: cap
etiquetes: [error-testing, frontend, sonar, esdeveniments]
---

# TG-866: Sonar detecta un valor per defecte inabastable

## Símptoma

El Quality Gate de la PR #312 ha donat 86,7 % de cobertura de codi nou, per sota del 90 % exigit, tot i passar els tests i Stryker.

## Causa

`EventSheet` assignava un valor per defecte a `bottomInset` i sempre passava un número a `SidePanel`, que tornava a declarar el mateix valor. La branca del segon valor per defecte era inabastable a través de la interfície pública.

## Correcció i test de regressió

S'elimina el segon valor per defecte i es fa obligatori el valor a `SidePanel`. Els tests existents comproven el marge a l'agenda i l'ús del panell al mapa. Cal confirmar el Quality Gate en la nova execució de CI.

## Lliçó

Evitar valors per defecte duplicats en components interns quan el punt d'entrada ja garanteix el valor.
