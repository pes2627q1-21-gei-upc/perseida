---
titol: "Sessió 2026-12-08: app de les publicacions de 24 h (TG-68)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-68"]
font: "TG-68, tasques #842 i #843; decisions de la persona responsable (08/12/2026); revisió de reviewer-arquitectura (08/12/2026); branca feature/TG-68-Publicacions-de-24-hores-frontend"
etiquetes: [sessio, sprint-3, publicacions, stories, frontend]
---

# Sessió 2026-12-08 · App de les publicacions de 24 h (TG-68)

## Objectiu

Portar l'app de TG-68 (#842) amb TDD, en quatre peces: dades, càlculs, fila de bombolles i visor.

## Què s'ha fet

- Feature nova `src/features/stories/`, connectada a `EventSheet`. Detall a [[frontend#Publicacions de 24 h (TG-68)]].
- `authorName` surt de `PostItem` cap a `features/posts/authorName.ts`, compartit amb les fotos.
- Textos ca/es/en, inclòs `STORY_NOT_FOUND`.
- Correccions de la revisió d'arquitectura (cap troballa crítica, dues d'altes).

## Decisions preses

De la persona responsable:

- La fila va al full del mapa (panell lateral al web), no a la pàgina de dades tècniques.
- Bombolles amb anell només si la foto no s'ha vist; es recorda al dispositiu.
- La branca parteix de la del backend (PR apilada sobre la #276).

No cal cap ADR nova.

## Canvis al vault

- [[frontend]] i [[model-de-domini]].
- Errors registrats:
  - [[2026-12-08-tg-68-review-frontend]]
  - [[2026-12-08-tg-68-api-simulada-sense-stories]]
  - [[2026-12-08-tg-68-text-d-error-no-aprovat]]

## Pendent / següents passos

- [ ] Provar a mà en un mòbil i al web: aspecte als temes, lector de pantalla, Escape i esborrat a iOS.
- [ ] Obrir la PR cap a la branca del backend (o `develop` quan es fusioni la #276).
- [ ] Menors de la revisió sense fer: «Foto enviada» es queda després d'esborrar-la; la llista no es refresca sola amb la fitxa oberta; el visor no fa scroll amb el text molt gran.
- [ ] #839: moderació, quan es fusioni TG-81.

## US de Taiga

- TG-68 (tasques #842 i #843)
