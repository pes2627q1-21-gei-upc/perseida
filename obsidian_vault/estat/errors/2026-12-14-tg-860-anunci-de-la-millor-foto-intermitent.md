---
titol: "TG-860: test intermitent de la fitxa per l'anunci de la millor foto"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-860", "TG-67"]
font: "CI de la PR #326 (job frontend), 14/12/2026"
fase: ci-mutants
capa: frontend
regressio: "src/features/events/components/EventSheet.test.tsx, does not announce anything before there is an error"
commit: "d29796ae"
llico: cap
etiquetes: [error-testing]
---

# La consulta de la millor foto anunciava un error dins d'un test de la fitxa

## Símptoma

`does not announce anything before there is an error` rebia l'anunci «No s'ha pogut carregar la millor foto.». Passava en local i a les capes inferiors de la pila, i fallava a la CI de la 3/3.

## Causa

El bloc de tests sembrava les subscripcions i les fotos de 24 h, però no la millor foto (TG-67). La consulta real fallava i, si ho feia abans de l'asserció, `useAnnounceOnIos` anunciava l'error. No la introdueix TG-860.

## Correcció

Sembrar `postKeys.best(event.id)` amb `{ post: null }`.

## Test de regressió

El mateix test. Es va reproduir de manera determinista afegint temporalment una espera de 500 ms abans de l'asserció.

## Lliçó

Cap de nova: cas aïllat. En un test que comprova que no s'anuncia res, cal sembrar totes les consultes dels components fills.
