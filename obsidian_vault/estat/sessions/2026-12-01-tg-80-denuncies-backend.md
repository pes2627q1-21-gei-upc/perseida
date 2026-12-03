---
titol: "Sessió 2026-12-01: denúncies de contingut, backend (TG-80, PR 1 de 3)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-80"]
font: "Taiga TG-80 (subtasques TG-729 a TG-732); branca feature/TG-80-denuncies-backend; revisió del subagent reviewer-arquitectura"
etiquetes: [sessio, backend, moderacio]
---

# Sessió 2026-12-01 · Denúncies de contingut, backend (PR 1 de 3)

## Objectiu

Portar la PR 1 de TG-80 («Denúncies de contingut i cua de revisió»): domini, servei, persistència i API del backend. La cua del panell (PR 2) i el diàleg de l'app (PR 3) queden per a les branques següents de la pila.

## Què s'ha fet

- Subtasques TG-729 a TG-732 passades a In progress abans d'escriure codi.
- Branca `feature/TG-80-denuncies-backend` des de `origin/develop`.
- TDD estricte: els commits `test:` (domini, servei, migració, repositori, adaptador, API i contracte OpenAPI) van abans dels `feat:` corresponents; el domini i el servei van en verd amb `a2365587` i la infraestructura amb `f50d5af3`, `d3c7d921` i `18ec1361`.
- Domini (`app/domain/reports`): `ContentReport`, enums, `resolve()`, errors i els ports `ContentReportRepository` i `ReportableContent`.
- Servei (`ReportService`): crear, llistar amb cursor opac i resoldre amb log.
- Infraestructura: taula `content_reports` amb `UNIQUE(reporter_id, content_type, content_id)` i índex `(status, created_at, id)`, repositori SQL, adaptador de contingut de 4 tipus i els 3 endpoints (`POST /api/reports`, `GET` i `PATCH /api/admin/reports`).
- Còpia de l'OpenAPI del frontend regenerada (`a66c772f`).
- La revisió va trobar una cursa en resoldre una denúncia: es va corregir amb compare-and-set (`f8d5da5f`); vegeu [[2026-12-01-tg-80-resolucio-concurrent-sense-compare-and-set]].
- Refactor: `INVALID_CURSOR` viu al domini amb la resta de codis (`abacd158`).
- Mutmut sobre `domain/reports`: 73,68 % (28 morts, 10 supervivents), per sobre del 70 % de [[0028-tdd-estricte-i-politica-de-testing-avancada]].

## Decisions preses

Cap ADR nova: un port i un adaptador nous seguint [[0016-ports-i-entitats-riques-al-domini]], [[0017-injeccio-de-dependencies-i-services-singleton]] i [[0018-errors-rfc-9457-amb-codis-estables]]. Decisions de detall preses durant la implementació:

- La cua s'ordena de la denúncia més antiga a la més nova, amb cursor exclusiu, perquè coincideix amb l'índex `(status, created_at, id)`.
- L'extracte d'una sortida és el títol, més la descripció si n'hi ha.
- El servei es construeix per petició des de `state.session_factory`, com `posts` i `outings`.
- `details` no té `max_length` a l'esquema: el 422 de 501 caràcters és `REPORT_DETAILS_TOO_LONG` del domini.

## Canvis al vault

Cap canvi als fitxers d'arquitectura: l'actualització de [[model-de-domini]] (atributs de `ContentReport`) i d'[[api]] (3 endpoints i codis d'error) va a la PR 3, com diu el pla.

## Pendent / següents passos

- [ ] Decidir si es vol un límit d'escriptura per usuària a `POST /api/reports` (com els posts, TG-645). No és al pla; la revisió ho va assenyalar.
- [ ] Passar TG-729 a TG-732 a Ready for test (amb confirmació).
- [ ] Obrir la pila amb `gh stack` i la PR cap a `develop` (decisió de la persona; vegeu [[pr-apilades-amb-gh-stack]]).
- [ ] PR 2 (`feature/TG-80-cua-panell`) i PR 3 (`feature/TG-80-denunciar-app`), amb el vault actualitzat a la PR 3.
- [ ] Aprovació d'una persona que no sigui l'autora i CI verda.

## US de Taiga

- TG-80 (tasques TG-729, TG-730, TG-731 i TG-732)
