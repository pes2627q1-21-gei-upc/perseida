---
titol: "TG-684: el test del reintent comprovava l'estat «busy» abans que React el pintés"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-76"]
font: "Execució repetida de jest durant el refactor, 04/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.test.tsx (keeps the retry button on screen, busy and ignoring taps, while the retry runs)"
commit: "pendent"
llico: cap
etiquetes: [error-testing]
---

# TG-684: el test del reintent comprovava l'estat «busy» abans que React el pintés

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El test «keeps the retry button on screen, busy and ignoring taps, while the retry runs» passava a vegades i fallava a vegades (5 de 6 execucions seguides). Rebia `busy: false, disabled: false` quan esperava `true`. Havia passat en verd en comitejar el `fix:`.

## Causa

El test esperava `exportMock` cridat dues vegades i llegia l'estat tot seguit. La crida a l'exportació comença abans que React pinti l'estat `isPending`, de manera que l'asserció podia llegir el botó encara en repòs. El codi era correcte.

## Correcció

El test espera l'estat mateix amb `waitFor` (que el botó de reintent sigui `busy` i `disabled`) i després prem el botó. No s'ha afeblit cap asserció.

## Test de regressió

El mateix test, corregit: 6 execucions seguides en verd.

## Lliçó

Cap canvi de convenció: un test d'un estat transitori espera l'estat, no la crida que el provoca (com també diu [[2026-11-25-tg-59-test-que-busca-abans-que-acabi-la-carrega]]).
