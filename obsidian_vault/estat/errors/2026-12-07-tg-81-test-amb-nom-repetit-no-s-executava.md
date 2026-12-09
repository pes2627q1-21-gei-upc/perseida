---
titol: "Un test nou amb el nom d'un altre no s'executava i semblava verd"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#711); branca feature/TG-81-moderation-broadcast, vermell del cicle D"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/direct_chat/test_direct_chat_repository.py (test_tg81_t5_count_unread_counts_only_the_approved_messages_of_the_other)"
commit: "1b041bc0"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un test nou amb el nom d'un altre no s'executava i semblava verd

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El test nou de `count_unread` passava abans d'implementar el filtre.

## Causa

Al mateix fitxer ja hi havia una funció amb el mateix nom (un test de `summaries_of`). Python es queda amb l'última definició: el test nou no s'executava.

## Correcció

S'ha reanomenat (`test_tg81_t5_count_unread_...`) i ara falla per aserció (`5 == 2`).

## Test de regressió

El test reanomenat.

## Lliçó

Cap canvi de skill: abans de donar per bo un vermell, comprova amb `grep` que el nom del test no és repetit (ruff no ho detecta en tests de mòdul). Primer cas.
