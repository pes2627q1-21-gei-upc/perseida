---
titol: "TG-73: test amb un text de 2000 caràcters que el domini ja rebutja"
tipus: error-testing
estat: corregit
data: "2026-11-30"
us: ["TG-73"]
font: "Sessió de TG-73 (30/11/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/infrastructure/direct_chat/test_fcm_push_notifier.py"
commit: "f15d1f22"
llico: cap
etiquetes: [error-testing]
---

# TG-73: test amb un text de 2000 caràcters que el domini ja rebutja

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un test del notifier del xat directe, escrit pel subagent `qa-tester`, usava un missatge de 2000 caràcters per comprovar el truncament del cos a 100 però el domini ja rebutja un text tan llarg.

## Causa

El test va suposar un màxim de text que no és el real: `MESSAGE_MAX_LENGTH` del domini és **1000** caràcters, de manera que un text de 2000 no és vàlid.

## Correcció

El cas llarg usa el màxim real de 1000 caràcters (`f15d1f22`); el cos continua truncat a 100 (99 més «…»).

## Test de regressió

`backend/tests/unit/infrastructure/direct_chat/test_fcm_push_notifier.py` (cas parametritzat de longitud: 101, 150 i 1000).

## Lliçó

Cas aïllat: el límit és al domini i es pot consultar a [[model-de-domini#Xat directe (domini implementat)]]. No cal canviar cap skill; el test va fallar pel motiu que calia (el domini).
