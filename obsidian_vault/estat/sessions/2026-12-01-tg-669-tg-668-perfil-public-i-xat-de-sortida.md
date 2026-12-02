---
titol: "Sessió 2026-12-01: perfil públic (TG-669) i xat per sortida (TG-668)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-669", "TG-668"]
font: "Taiga: US TG-669 i TG-668; pila de PR apilades (TG-669 PR 1 i 2, TG-668 PR 3 a 6); git log de la branca feature/TG-668-vault-xat-sortida"
etiquetes: [sessio, backend, frontend, xat, sortides, perfil]
---

# Sessió 2026-12-01 · Perfil públic (TG-669) i xat per sortida (TG-668)

## Objectiu

Portar dues US en una pila de PR apilades: el perfil públic d'un usuari (TG-669) i el xat per sortida (TG-668), amb la documentació al vault a l'última PR de la pila.

## Què s'ha fet

- **TG-669, perfil públic (PR 1 i 2):**
  - Backend: `GET /api/users/{user_id}` amb `id`, `display_name`, `avatar_url` i `created_at`; `404 USER_NOT_FOUND` per a un usuari inexistent o esborrat. Contracte a [[api]] i [[model-de-domini#Perfil públic d'un usuari (implementat)]].
  - Frontend: ruta `users/[id]`, `PublicProfileScreen`, `UserName` (el nom enllaça al perfil des de sortides, publicacions i missatges de xat) i `getPublicUser`/`usePublicUser`.
- **TG-668, xat per sortida (PR 3 a 6):**
  - PR 3, participants: taula `outing_participants` (migració `b7d3f1a9c205`, amb l'autora de les sortides existents), `PUT`/`DELETE /api/outings/{id}/participation`, `409 OUTING_AUTHOR_CANNOT_LEAVE` i `is_participant` a la resposta.
  - PR 4, backend del xat generalitzat: `chat_rooms` amb `event_id` o `outing_id` i `CHECK` (migració `c9a4e7d1b538`), `RoomTarget`/`ChatRoom`, accés per tipus, sala `chat:outing:<id>`, REST de xat de sortida, `ChatRoomResponse` amb `kind` i `outing_id`, i revocació en deixar la sortida. Detall a [[chat#Xat de sortida (TG-668)]] i [[postgres]].
  - PR 5, frontend: ruta `chat/outing/[outingId]`, llista de xats amb `kind`, i apuntar-s'hi, deixar-la i obrir el xat des de la sortida. Detall a [[frontend#Xat de sortida i participació (TG-668)]].
  - PR 6, aquesta: ADR, arquitectura al vault i catàleg d'errors.
- **Mètode:** TDD estricte ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]]): commits `test:` abans dels `feat:`.

## Decisions preses

- [[0038-xat-per-sortida-sala-generalitzada-i-participants]] (`acceptada`, commit e81f82f8). Cap altra ADR nova.

## Desviacions i deute

- **Numeració:** l'ADR és el 0038 i no el 0037, perquè el 0037 el reserva la PR #187 de TG-69, encara no fusionada. Al vault d'aquesta branca la numeració salta del 0036 al 0038 fins que es fusioni.
- **Excepció d'import-linter:** `outing_service -> domain.realtime.models` a `ignore_imports` de `backend/pyproject.toml`. Alternativa descartada: un port `RoomRevocation`.
- **Esborrar una sortida no revoca** la sala als sockets oberts (la cascada n'esborra sala i missatges).
- **El `downgrade` de `c9a4e7d1b538`** elimina les sales de sortida i els seus missatges.
- **Atomicitat resolta** (#194): crear la sortida i apuntar-hi l'autora ja és atòmic i l'ADR ja no la porta com a deute.
- La resta de deutes és a l'apartat «Negatives» de l'ADR.

## Errors trobats

- [[2026-12-01-tg-669-mutation-score-per-tests-sense-valors-exactes]]
- [[2026-12-01-tg-668-ruff-isort-al-test-de-participants]]
- [[2026-12-01-tg-668-rebase-trenca-tests-per-la-paginacio]]

## Canvis al vault

- Nova: [[0038-xat-per-sortida-sala-generalitzada-i-participants]].
- Actualitzades: [[chat]], [[postgres]], [[model-de-domini]], [[api]], [[frontend]], [[00-index]], i enllaços a l'ADR-0038 a [[0033-xat-per-esdeveniment-sala-missatge-i-flux]], [[0030-protocol-websocket-i-revocacio-per-pub-sub]] i [[0034-outbox-xat-directe]].
- Catàleg d'errors de la skill `gestio-errors`: `OUTING_AUTHOR_CANNOT_LEAVE` (409) i `OUTING_NOT_FOUND` també a la participació i al xat de sortida; `.claude/skills/` regenerat amb `node .agents/scripts/sync-skills.mjs`.

## Pendent / següents passos

- [ ] La persona responsable aprova i fa fusionar les PR de la pila, per ordre, i una persona que no sigui l'autora les revisa.
- [ ] Veure en verd la CI de cada PR (tests d'integració i de contracte, Stryker, lint i import-linter).
- [x] Acceptar l'ADR-0038 (`estat: acceptada`).
- [ ] Renumerar l'ADR-0038 si cal quan es fusioni la PR #187 (TG-69).
- [ ] Actualitzar l'estat de les US i les tasques a Taiga (Ready for test i esforç real).
- [ ] Decidir si es corregeixen els deutes de l'ADR (revocació en esborrar la sortida, port `RoomRevocation`).
- [ ] Prova en dispositiu del xat de sortida i de l'anunci de la participació (TalkBack i VoiceOver).

## US de Taiga

- TG-669 (perfil públic)
- TG-668 (xat per sortida)
