---
titol: "TG-740: el camp hidden del domini va trencar l'INSERT dels missatges directes"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-740"]
font: "Branca feature/TG-740-ocultar-backend, commit 25633af3 (03/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/direct_chat/test_direct_chat_repository.py"
commit: "25633af3"
llico: cap
etiquetes: [error-testing, xat-directe, persistencia, moderacio]
---

# TG-740: el camp hidden del domini va trencar l'INSERT dels missatges directes

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En afegir `hidden` a `DirectMessage`, 41 tests del xat directe van fallar amb `sqlalchemy.exc.CompileError: Unconsumed column names: hidden`.

## Causa

`SqlDirectMessageRepository.add` desa el missatge amb `.values(**message.model_dump())`: tot camp nou del domini es converteix en una columna. `hidden` no és una columna (a la taula és `hidden_at`).

## Correcció

Commit `25633af3`: `model_dump(exclude={"hidden"})` en desar. Un missatge nou mai no està ocultat.

## Test de regressió

`backend/tests/integration/direct_chat/test_direct_chat_repository.py` (tots els que desen missatges).

## Lliçó

Cap: la suite ho detecta de seguida. Quan un repositori desa amb `model_dump()`, un camp derivat del domini s'ha d'excloure.
