---
titol: "Un TypeError del constructor amagava un tall erroni del test"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#709); branca feature/TG-81-moderation-enqueue, cicle B (xat)"
fase: roig-inesperat
capa: backend
regressio: "tests/unit/application/chat/test_chat_service.py"
commit: "c2c40079"
llico: skill
etiquetes: [error-testing, moderacio]
---

# Un TypeError del constructor amagava un tall erroni del test

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En el vermell del cicle B, els tests unitaris de `ChatService` fallaven tots amb un `TypeError` (el constructor encara rebia el moderador). En fer el verd, un test continuava en vermell: comprovava `env.calls[-5:]` sobre una seqüència de 4 crides.

## Causa

El `TypeError` aturava el test abans de les asercions, de manera que l'error propi del test (el tall `[-5:]`) no es podia veure en el vermell. És la mateixa causa que [[2026-12-05-tg-81-test-d-immutabilitat-sense-anotar]]: un error de l'API que encara no existeix amaga un error del test.

## Correcció

Commit `test:` (`c2c40079`) que corregeix el tall a `[-4:]` i adapta dos tests del repositori amb sessió simulada, abans del `feat:`. Al cicle C, el subagent va validar les asercions aplicant el verd en una còpia d'un sol ús abans de comitar el vermell, i no hi va haver cap sorpresa.

## Test de regressió

Els mateixos tests de `tests/unit/application/chat/test_chat_service.py`, que ara passen amb el verd.

## Lliçó

La causa es repeteix (segona vegada), així que la lliçó és obligatòria ([[retroalimentacio-de-testing]]). S'ha ampliat el pas ROIG de la skill `testing-tdd` i el flux del subagent `qa-tester`: si el vermell s'atura abans de les asercions (`ImportError`, o `TypeError` d'un constructor o una signatura que encara no existeix), cal validar les asercions aplicant el verd en una còpia d'un sol ús.
