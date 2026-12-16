---
titol: "TG-812: API de la cua de revisió i resolució (2/5)"
tipus: sessio
estat: vigent
data: "2026-12-11"
us: ["TG-812"]
font: "US TG-812, tasca #845; branca feature/TG-812-moderation-review-api, apilada sobre feature/TG-812-moderation-review-domain (PR #278)"
etiquetes: [sessio, moderacio, backend, api]
---

# Sessió 11/12/2026 · TG-812, cua i resolució a l'API (2/5)

## Objectiu

Tancar la tasca 2/5 (#845) de [[TG-812]] sobre la base actualitzada de `develop` (`2f9dbd93`, amb TG-68 ja fusionat): rebasar la pila de TG-812, resoldre el doble head d'Alembic a la 1/5, completar les verificacions de DoD de la 2/5 (`diff-cover`, `mutmut`, frontend, `reviewer-arquitectura`) i deixar preparat el text de la PR (borrador).

## Què s'ha fet

- **Rebase sobre `develop` (`2f9dbd93`) i head d'Alembic a 1/5 (`feature/TG-812-moderation-review-domain`, punta `f2ea21d2`):**
  - Rebase en cascada de `-domain` i `-api` sobre `origin/develop` resolent els conflictes a `frontend/openapi/openapi.json` (regenerat amb `export_openapi` i `pnpm api:generate`) i `backend/tests/integration/test_moderation_state_migration.py`.
  - Cicle TDD a la 1/5 per encadenar `c5e8a1f3d927` després de `a7c41e9b3d52` (`d4c87c87` `test:` en vermell → `a52cc0b7` `fix:`; 132 tests de migració verds amb `-n 2`).
  - Actualització dels SHA rebasats a [[2026-12-08-tg-812-domini-i-registre-de-revisio]] i a les tres notes d'error de la 1/5 (`f2ea21d2`).
- **Capa 2/5 (`feature/TG-812-moderation-review-api`, base `feature/TG-812-moderation-review-domain`):**
  - Tres parells TDD de la sessió anterior rebasats:
    - Servei `ModerationReviewService`, cursor enter i referència del contingut moderat (`f51f4ba9`, `1fbe39af`).
    - Repositori `SqlModerationReviews` i adaptadors `ReviewableContent` per mòdul (`465f5883`, `5088466f`).
    - Endpoints `GET /api/admin/moderation-reviews` i `PATCH /api/admin/moderation-reviews/{review_id}` (`1445c73b`, `94effe6e`).
  - Textos i18n ca/es/en per a `MODERATION_REVIEW_CONFLICT` i `MODERATION_REVIEW_NOT_FOUND` a `frontend/locales/{ca,es,en}.json` (`2d657c04`), detectats en vermell per `src/shared/i18n/adminErrors.test.ts` (després 4/4 verds).

## Decisions preses

Cap decisió d'arquitectura nova fora de les ja preses a [[2026-12-08-tg-812-domini-i-registre-de-revisio]] (l'ADR de TG-812 es redactarà a la 5/5).

## Verificació

- **Backend (BD temporal `perseida_tg812rb`):**
  - `ruff check .`, `ruff format --check .`, `mypy .`, `lint-imports` (21 contractes mantinguts, 0 trencats), `alembic heads` (un sol head `c5e8a1f3d927`): tots verds.
  - Suite completa amb `-n 4 -m "not quarantine"`: **6921 passed**, **76 subtests passed**, cobertura global **99 %**.
  - `diff-cover` contra `feature/TG-812-moderation-review-domain`: **100 %** (319/319 línies).
  - `mutmut` sobre `app/domain/moderation/models.py`: **87,50 %** (7/8 mutants morts).
- **Frontend:**
  - `pnpm lint`, `pnpm typecheck`, `pnpm api:generate` (sense diff a `schema.d.ts`): verds.
  - Suite `pnpm test --coverage --ci`: 425/426 suites (5825/5828 tests) abans d'afegir els textos i18n; després del fix, `adminErrors.test.ts` 4/4 verd + `lint` + `typecheck` verds.
- **Review (`reviewer-arquitectura`):** cap troballa crítica, alta ni mitjana (només 1 nota informativa baixa sobre afegir un contracte `forbidden` propi per a `moderation` a `pyproject.toml`).

## Canvis al vault

- Actualització de SHA a [[2026-12-08-tg-812-domini-i-registre-de-revisio]] i a les tres notes d'error de la 1/5 (a la branca `-domain`).
- Aquesta nota de sessió.

## Pendent / següents passos

- [ ] Push (`--force-with-lease`) de `-domain` i `-api` per part de la persona responsable, i obertura en borrador de la PR de 2/5 amb base `feature/TG-812-moderation-review-domain`.
- [ ] Review d'una altra persona, CI en verd i fusió a `develop` de 1/5 i 2/5.
- [ ] 3/5–4/5: estat rebutjat al client i cua al panell d'administració.
- [ ] 5/5: ADR nova, actualització del vault i `privacy.html`.

## US de Taiga

- TG-812 (tasca #845)
