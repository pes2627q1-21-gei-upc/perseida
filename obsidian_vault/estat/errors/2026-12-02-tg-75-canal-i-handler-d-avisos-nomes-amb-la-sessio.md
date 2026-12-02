---
titol: "TG-75: el canal d'Android i el handler dels avisos només s'aplicaven amb la sessió llesta"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/navigation/__tests__/rootLayoutReminderPresentation.test.tsx"
commit: "5d11e575"
llico: cap
etiquetes: [error-testing]
---

# TG-75: el canal d'Android i el handler dels avisos només s'aplicaven amb la sessió llesta

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera versió de `useReminderPresentation` s'activava amb `isReady`, com la navegació. Un avís que arriba amb l'app tancada o abans de l'inici de sessió cau al canal per defecte: sense vibració ni llum i amb un nom genèric.

## Causa

Els tests de la primera passada només comprovaven que el hook cridava `expo-notifications`, no **quan**. No hi havia cap prova de l'arrencada en fred.

## Correcció

El canal i el handler es creen al layout arrel, sense esperar la sessió; només la navegació espera `isReady` (`5d11e575`, amb el `test:` `eb929afa` abans).

## Test de regressió

`rootLayoutReminderPresentation.test.tsx` comprova que la presentació s'aplica en muntar, sense sessió.

## Lliçó

Cap de nova: quan el comportament depèn de **quan** s'executa un efecte (arrencada en fred, abans de la sessió), cal un test que ho fixi.
