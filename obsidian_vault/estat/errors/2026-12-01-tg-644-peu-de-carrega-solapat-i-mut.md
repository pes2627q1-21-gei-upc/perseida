---
titol: "TG-644: el peu de càrrega se solapava amb l'última fila i no s'anunciava"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-644"]
font: "Revisió del subagent reviewer-arquitectura sobre el diff de la branca, 01/12/2026"
fase: review
capa: frontend
regressio: "frontend/src/features/outings/components/OutingList.test.tsx (peu de la llista)"
commit: "5bdfeb13"
llico: cap
etiquetes: [error-testing]
---

# TG-644: el peu de càrrega se solapava amb l'última fila i no s'anunciava

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Mentre es carregava la pàgina següent, l'indicador del peu de `OutingList` desbordava i se solapava amb l'última fila (a Android i a la web). Un lector de pantalla no anunciava que s'estava carregant.

## Causa

El peu era un `View` amb `height: insets.bottom`, que val 0 fora d'iOS, de manera que no tenia espai propi. L'indicador portava només una `accessibilityLabel`, i això no es llegeix quan l'element apareix: calen una regió viva o un anunci explícit, com ja fa `OutingsStatus`.

## Correcció

El peu té `minHeight` amb el token `spacing.xl` i `paddingBottom: insets.bottom`, `accessibilityLiveRegion="polite"` i, a iOS, `announceForAccessibility(t('outings.loading'))` quan `loadingMore` passa a cert. Sense claus i18n noves.

## Test de regressió

`OutingList.test.tsx`: regió viva, espai vertical propi amb insets 0, anunci a iOS i cap anunci a Android.

## Lliçó

Cap canvi de skill ni de convenció: la guia d'accessibilitat del frontend ja demana anunciar els canvis d'estat. Falta la prova en dispositiu (VoiceOver, TalkBack, contrast i layout del peu), que consta com a pendent a la nota de sessió.
