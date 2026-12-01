---
titol: "TG-668: ruff (isort) fallava al test d'integració del repositori de participants"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-668"]
font: "CI de la PR #194, 01/12/2026; sessió [[2026-12-01-tg-669-tg-668-perfil-public-i-xat-de-sortida]]"
fase: ci-mutants
capa: backend
regressio: "backend/tests/integration/test_outing_participant_repository.py (el mateix fitxer; el lint de la CI el comprova)"
commit: "03443b65"
llico: cap
etiquetes: [error-testing]
---

# TG-668: ruff (isort) fallava al test d'integració del repositori de participants

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La CI de la PR #194 va fallar al pas de lint: `ruff` (regla d'ordenació d'imports, isort) rebutjava els imports del fitxer de test del repositori de participants.

## Causa

Els imports no estaven ordenats. En local només s'havia executat el fitxer de test nou i els tipus, no `ruff check .` sobre tot el backend, de manera que l'error només va aparèixer a la CI.

## Correcció

Imports ordenats al fitxer (3 línies).

## Test de regressió

No s'automatitza: el pas de lint de la CI ja és el control. Es comprova a mà amb `ruff check .` des de `backend/`.

## Lliçó

Executar `ruff check .` (i el format) **complet** abans de pujar, no només sobre els fitxers tocats. Cas aïllat que cobreix la CI; no cal canviar cap skill (`llico: cap`).
