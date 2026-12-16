---
titol: "TG-684: getByRole('alert') trobava diversos elements a la fitxa de l'esdeveniment"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-76"]
font: "Escriptura del test en vermell (subagent qa-tester), 04/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.test.tsx (bloc «EventSheet add to calendar»: localitza el missatge amb findByText)"
commit: "c30cd6ef"
llico: cap
etiquetes: [error-testing]
---

# TG-684: getByRole('alert') trobava diversos elements a la fitxa de l'esdeveniment

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Als tests del botó «Afegeix al calendari», `getByRole('alert')` fallava amb «Found multiple elements».

## Causa

`EventSheet` renderitza `EventPosts`, que ja té un `role="alert"` propi (sessió caducada). El rol `alert` no és únic a la fitxa.

## Correcció

Els tests localitzen el missatge d'error pel text (`findByText(i18n.t('errors.X'))`) i comproven `accessibilityRole` i `accessibilityLiveRegion` sobre aquest element.

## Test de regressió

`EventSheet.test.tsx`, bloc «EventSheet add to calendar (TG-76)».

## Lliçó

Cap canvi de convenció: en una pantalla que barreja components, no s'ha de suposar que un rol d'accessibilitat és únic; es localitza l'element pel text.
