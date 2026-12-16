---
titol: "Sessió 2026-12-04 · segona review de la PR #217"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-78"]
font: "Segona review de la PR #217 (AlexGa03, 04/12/2026, canvis demanats); verificació local"
etiquetes: [sessio, pr, backend, review, seguretat]
---

# Sessió 2026-12-04 · segona review de la PR #217

## Objectiu

Atendre la segona review de la PR #217 (TG-78, backend de la gestió d'usuaris i la suspensió de comptes, PR 1 de 2).

## Què s'ha fet

- **NUL a la cerca (alta):** `q` rebutja el NUL amb `pattern`, i el resultat és un 422 en lloc d'un 500. `openapi.json` regenerat; `schema.d.ts` no canvia. Commits `81292eb3` (test) i `f888aa75` (fix).
- **Neteja del motiu (mitjana):** `clean_user_text` + `has_visible_text`, amb la llargada validada a part. Commits `db4fbac8` (test) i `56141c96` (fix).
- **`no-store` a `/api/admin` (suggeriment, acceptat per la persona responsable):** totes les rutes d'administració. Commits `230c5c57` (test) i `8a05ad84` (fix).
- **Vault (mitjana):** model de domini, API, esmena a l'ADR-0023, i `no-store` a seguretat i a l'ADR-0024. Commits `22d0338e` i `60380a74`.
- Verificació local amb PostgreSQL i Redis: ruff, format, mypy, import-linter (15 contractes) i un sol head d'Alembic, tot correcte. Suite del backend en paral·lel: 4237 tests verds, cobertura del 99,56 %. Test de contracte (schemathesis) verd. Mutation testing del domini canviat: 100 %.
- La fallada de `direct_chat/test_direct_ws.py` que va veure el revisor no s'ha reproduït a la suite completa. Aquesta PR no toca aquest fitxer.

## Decisions preses

- `no-store` a tot `/api/admin`, no només a `/api/admin/users` (decisió de la persona responsable).
- Els camps de suspensió de `users` són només l'estat actual; l'historial de sancions continua pendent (esmena a [[0023-convencions-del-model-de-dades|ADR-0023]]).

## Canvis al vault

- [[model-de-domini]], [[api]], [[0023-convencions-del-model-de-dades]], [[seguretat]] i [[0024-defensa-en-profunditat-contra-injeccio-sql-i-xss]].
- 3 notes d'error (fase `review`):
  - [[2026-12-04-tg-78-nul-a-la-cerca-d-usuaris]]
  - [[2026-12-04-tg-78-motiu-netejat-com-a-text-extern]]
  - [[2026-12-04-tg-78-vault-sense-actualitzar]]
- Aquesta nota.

## Pendent / següents passos

- [ ] Fer push, comprovar la CI de la PR #217 i respondre la review.
- [ ] Lliçons de dues notes d'error: afegir a `backend-adaptador` i `backend-entitat-domini` les pautes del NUL i de `clean_user_text` (decidir si en aquesta PR o a part).
- [ ] Afegir les claus i18n `errors.<CODE>` dels 7 codis a la PR 2 (frontend), i la part de frontend del vault.

## US de Taiga

- TG-78
