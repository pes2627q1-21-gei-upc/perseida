---
titol: "TG-75: el handler de primer pla mostrava també els push del xat"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/notifications/reminderPresentation.test.tsx"
commit: "f8a3e0b3"
llico: cap
etiquetes: [error-testing]
---

# TG-75: el handler de primer pla mostrava també els push del xat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`setNotificationHandler` és global: en activar el banner, la llista i el so en primer pla per als recordatoris, també s'aplicava als push del xat, que fins llavors tenien un altre comportament.

## Causa

El handler no distingia pel `type` del `data` de la notificació; un handler d'`expo-notifications` afecta totes les funcionalitats de l'app.

## Correcció

El handler només mostra els recordatoris; la resta es comporta com abans (`f8a3e0b3`, amb el `test:` `406332c6` abans).

## Test de regressió

`reminderPresentation.test.tsx`: el primer pla només mostra els recordatoris, no els push del xat.

## Lliçó

Cap de nova: un handler global d'`expo-notifications` s'ha de filtrar pel `type` i la prova ha d'incloure una notificació d'una altra funcionalitat.
