---
titol: "Sessió 2026-12-10: un sol head d'Alembic després de TG-741 (TG-741)"
tipus: sessio
estat: vigent
data: "2026-12-10"
us: ["TG-741"]
font: "Avís de l'equip: develop amb dos heads d'Alembic després de fusionar #281"
etiquetes: [sessio, backend, migracions, alembic]
---

# Sessió 2026-12-10 · Un sol head d'Alembic (TG-741)

## Objectiu

Deixar `develop` amb un sol head d'Alembic. La migració de TG-741 (#281) i la de TG-62 (#287) penjaven totes dues de `f3c6a9d2e481`.

## Què s'ha fet

- Diagnosi: dos heads, `a4d81c6e7f20` (imatge de la denúncia, TG-741) i `a7d2f4c8b913` (`follows`, TG-62). Cap de les dues és a `main`, així que no han arribat a producció.
- Commit `test:` en vermell a `backend/tests/integration/test_alembic.py`: `a4d81c6e7f20` ha de penjar de `a7d2f4c8b913`. Mateix patró que els tests de TG-75, TG-97 i TG-96.
- Commit `fix:`: `down_revision` de `a4d81c6e7f20` passa a `a7d2f4c8b913`. Es reenllaça la cadena; no cal una migració de merge perquè res no s'ha desplegat.
- Branca `feature/TG-741-un-sol-head-alembic` des de `develop`.

## Decisions preses

Cap ADR nova. Es manté el criteri de [[0025-cd-per-ssh-amb-rollback-i-downgrade-de-migracions]]: cadena lineal de migracions.

## Canvis al vault

- Aquesta nota.

## Pendent / següents passos

- [ ] Push i PR cap a `develop` (ho decideix la persona).
- [ ] Comprovar a la CI els tests d'upgrade/downgrade amb PostgreSQL (en local s'han saltat sense `POSTGRES_HOST`).

## US de Taiga

- TG-741
