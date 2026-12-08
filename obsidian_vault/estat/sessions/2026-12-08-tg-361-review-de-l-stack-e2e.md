---
titol: "Sessió TG-361 · review de l'stack E2E (PR #257–#260)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-361"]
font: "Reviews de les PR #257, #258, #259 i #260; commits de les branques feature/TG-361-*"
etiquetes: [sessio, testing, e2e, review]
---

# Sessió 2026-12-08 · review de l'stack E2E

## Objectiu

Atendre els canvis demanats a les quatre PR de l'stack de TG-361 i deixar-les sense conflictes i amb la CI verda.

## Canvis per PR

- **#257 (backend):** el mode E2E passa de `app/e2e/` a `app/infrastructure/e2e/`, perquè el contracte `layers` d'import-linter el vigili. El port `TestRoleStore` va al domini d'`auth` (ADR-0016). El `TestLoginService` es construeix un cop al `lifespan` (ADR-0017), amb el test en vermell abans. El mode E2E queda descrit a [[backend-hexagonal#Mode E2E]].
- **#258 (frontend):** tests unitaris d'`aria-checked` a `GelSegmented` (ràdio sí, pestanyes no) i de l'`overflow` de `SkyBackground`, que el fix `fix(admin)` no tenia. S'han vist en vermell revertint el fix. L'ordre `fix:` abans de `test:` d'aquell commit queda com a excepció documentada a la PR.
- **#259 (CI):** [[testing]] diu que la CI també corre a les PR cap a `feature/**`. El servei `seed` del Compose E2E crida el mòdul nou.
- **#260 (vault):** [[testing]], [[frontend]], [[0028-tdd-estricte-i-politica-de-testing-avancada]] i la sessió del 06/12 ja diuen que `chat` passa i que el workflow mòbil és actiu. Els camps `commit:` de les notes d'error apunten als commits actuals. Les lliçons pendents s'han aplicat: la de Stryker a la skill `testing-mutation` i la de l'emulador a [[testing#Entorn de les proves E2E (TG-361)]].

## Decisions

- Cap ADR nova: els canvis apliquen ADR-0016, ADR-0017 i ADR-0028.
- No s'ha reescrit l'historial per reordenar commits antics; els canvis són commits nous i l'stack s'ha rebasat en cascada.

## Segona ronda de la review

- **#257:** tests unitaris de `TestLoginService` i d'`AuthService.login_test_identity` (ordre `get_status` → `set_role` → sessió; cap sessió si el rol falla; compte suspès, bloquejat o eliminat). Un mutant que treu la comprovació d'estat els fa fallar.
- **#259:** el job `frontend` de la CI executa el test unitari de `frontend/.maestro/check_chat_history.py`. El títol ja no diu «en esborrany».
- **#260:** READMEs del frontend en tres idiomes amb l'estat real de l'E2E; coherència de [[frontend]] i de la sessió [[2026-12-06-tg-361-e2e]]; lliçons de [[2026-12-06-tg-361-apk-release-bloqueja-http-local]] i [[2026-12-06-tg-361-seed-uuid-v4-trenca-la-llista-d-esdeveniments]] al dia; el criteri 5 (APK release signat amb la clau de debug) a [[proves-e2e]].
- **Lliçons aplicades:** [[2026-12-06-tg-361-router-e2e-trenca-el-contracte-d-arquitectura]] passa a `llico: skill` (skill `backend-adaptador`) i [[2026-12-06-tg-361-composer-del-xat-tapat-pel-teclat-a-android]] a `llico: convencio` ([[testing#Entorn de les proves E2E (TG-361)]]).

## Pendent

- [ ] Aprovació de les quatre PR per una persona que no sigui l'autora.

## US de Taiga

- TG-361 (E2E del panell d'administració i de l'app Android).
