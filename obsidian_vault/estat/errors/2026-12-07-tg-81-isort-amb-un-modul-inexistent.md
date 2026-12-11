---
titol: "isort de ruff tractava com a extern un mòdul que encara no existia"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#710); branca feature/TG-81-moderation-worker, vermell del cicle B (0c9657b2)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/application/moderation/test_moderation_worker.py (el lint de la CI el comprova)"
commit: "0c9657b2"
llico: cap
etiquetes: [error-testing, moderacio]
---

# isort de ruff tractava com a extern un mòdul que encara no existia

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En el vermell del cicle B, `ruff check --fix` movia l'import del worker al grup d'imports de tercers, i en crear el mòdul el tornava a moure.

## Causa

isort classifica els imports segons els mòduls que troba: `app.application.moderation.worker` encara no existia, de manera que el considerava de tercers.

## Correcció

El test importa el submòdul des del paquet, que sí existeix (`from app.application.moderation import worker`), i l'ordre ja no canvia en fer el verd.

## Test de regressió

El mateix fitxer de test; `ruff check` a la CI.

## Lliçó

En un vermell que importa un mòdul nou, importar-lo des del paquet existent. Cas aïllat, diferent de [[2026-12-01-tg-668-ruff-isort-al-test-de-participants]] (allà no s'havia executat ruff); sense canvi de skill.
