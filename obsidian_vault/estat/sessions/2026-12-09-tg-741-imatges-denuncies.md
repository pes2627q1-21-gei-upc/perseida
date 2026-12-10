---
titol: "Sessió 2026-12-09: imatge de la publicació denunciada a la cua (TG-741)"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-80", "TG-741"]
font: "Taiga: tasca TG-741 (9/9 de TG-80); decisió de Raquel (09/12/2026)"
etiquetes: [sessio, reports, imatges, taiga, tdd]
---

# Sessió 2026-12-09 · Denúncia d'imatges (TG-741)

## Context

TG-741 era «en espera» fins que existís una pujada d'imatges d'usuària. Ara n'hi ha una (TG-96, [[0044-imatges-de-les-publicacions-al-volum-de-media]]), però la imatge és un camp opcional de la publicació, sense identificador propi.

## Decisions

- **No s'afegeix el tipus `image`** a `ReportedContentType`: denunciar la publicació ja cobreix la seva imatge (Raquel, 09/12/2026).
- Tancada en un primer moment sense codi; reoberta perquè la cua només mostrava l'extracte de text i qui modera no veia la foto.
- **Còpia de la ruta en denunciar** (opció recomanada, Raquel): columna `content_image_path`, com `content_excerpt`. Consultar la publicació en llegir la cua s'ha descartat: una consulta més per pàgina i es perdria en esborrar-la.

## Què s'ha fet

- Branca `feature/TG-741-imatge-cua-denuncies`, des de `develop`. Tasca TG-741 a In progress i títol reescrit.
- Backend: migració `a4d81c6e7f20`, `ReportedContent.image_path`, `ContentReport.content_image_path`, el servei i la cerca de la publicació; l'API afegeix `content_image_url`. OpenAPI i `schema.d.ts` regenerats. Detall a [[api#Denúncies de contingut (TG-80)]] i [[model-de-domini#Denúncia de contingut (implementat)]].
- Frontend: `ReportRow` mostra la imatge amb text alternatiu ca/es/en. Detall a [[frontend#Denúncies: cua del panell (TG-80)]].
- Commits (TDD, ADR-0028): `6404c471 test(reports)` en vermell i `03b942e2 feat(reports)`.

## Verificació

- Unitaris de les denúncies i còpia de l'OpenAPI: en verd. Integració de les denúncies amb PostgreSQL i Redis: en verd, tret de `test_tg740_a_message_of_the_room_of_a_hidden_outing_cannot_be_reported`, que ja fallava sense els canvis d'aquesta tasca (comprovat amb `git stash` de `backend/app`) i no s'ha investigat. Jest de `features/reports` (115), ruff, mypy, tsc i eslint en verd.
- Només s'ha provat en local; la CI no ha corregut.

## Pendents

- Si l'autora esborra la publicació, la imatge del panell queda trencada (només es veu el text alternatiu). No hi ha cap estat de «imatge no disponible».
- Mutation testing del frontend i del domini sense executar en local.
- Investigar el test de TG-740 que falla en local.
- Push i PR cap a `develop` (els fa la persona).
