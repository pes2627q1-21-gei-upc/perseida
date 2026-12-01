---
titol: "Sessió 2026-12-01: paginació keyset de GET /api/outings (TG-644)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-644"]
font: "Taiga: tasca #644; decisions de Raquel en aquesta sessió (01/12/2026); proves locals del backend (unit) i del frontend (Jest dels fitxers afectats)"
etiquetes: [sessio, backend, frontend, sortides]
---

# Sessió 2026-12-01 · Paginació keyset de les sortides (TG-644)

## Objectiu

Que cap resposta de `GET /api/outings` passi de `limit` elements i que les llistes de l'app mostrin totes les sortides pàgina a pàgina. Ve de la revisió de TG-629 ([[2026-11-17-tg-629-sortides-backend]]).

## Què s'ha fet

- **Backend:** `limit` (1 a 50, per defecte 20) i `cursor` opac sobre `(starts_at, id)`, amb `next_cursor` a la resposta `{outings, next_cursor}`. Es reutilitza `app/application/shared/cursor.py`. Contracte a [[api#Sortides d'observació (TG-629)]].
- **Frontend:** `useOutings` passa a `useInfiniteQuery`; les llistes carreguen més amb `onEndReached`; el mapa encadena totes les pàgines. Detall a [[frontend#Sortides d'observació (TG-629)]].
- **OpenAPI:** còpia del frontend (`openapi.json` i `schema.d.ts`) regenerada.
- **Mètode:** TDD estricte ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]): commits `test:` abans dels `feat:`.

## Decisions

Cap ADR nova. Decisions de Raquel:

- El mapa carrega totes les pàgines perquè no perdi marcadors.
- Un `limit` fora de rang és `VALIDATION_ERROR` (422) i un cursor invàlid és `INVALID_CURSOR`, el codi dels posts: no cal cap codi ni text nou.
- El peu de càrrega de la pàgina següent reutilitza la clau `outings.loading`.
- Els tests d'integració (Postgres) i de contracte es verifiquen a la CI.

## Pendent / següents passos

- [ ] Veure en verd a la CI els tests d'integració i de contracte; la consulta SQL (comparació de tupla amb `limit + 1`) no s'ha executat contra Postgres en local.
- [ ] `ix_outings_starts_at` és un índex només de `starts_at`, no de `(starts_at, id)`; si cal un recorregut complet per índex, caldria una migració (no demanada).
- [ ] Mutation del frontend: 42 mutants instrumentats; el score el dona la CI.
- [ ] PR cap a `develop` quan Raquel ho demani.

## US de Taiga

- Tasca #644 (Sprint 3).
