---
titol: "Sessió 2026-12-03: ocultar el contingut denunciat, backend (TG-740, PR 1 de 2)"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-740"]
font: "Taiga: US TG-740 i tasques #822-#826; decisions de Manel (03/12/2026); codi a backend/app/{domain,infrastructure}/{reports,chat,direct_chat,outings,posts}"
etiquetes: [sessio, sprint-3, moderacio, denuncies, xat, backend]
---

# Sessió 2026-12-03 · Ocultar el contingut denunciat, backend (TG-740)

## Objectiu

Primera PR de TG-740 (backend): quan una denúncia es marca com a revisada, el contingut deixa de veure's. La segona PR (apilada) posarà «Missatge ocultat per moderació» a l'app.

## Què s'ha fet

- `hidden_at` a `chat_messages`, `direct_messages`, `outings` i `posts` (migració reversible `c4d7e2a9f740`).
- `ContentReport.hides_content` (cert si és `reviewed`). `SqlContentReportRepository.update` oculta el contingut en la mateixa transacció que el compare-and-set, amb la sentència `hide_content` de `reports/content.py`, només si encara és visible.
- Sortides i publicacions: les lectures filtren `hidden_at IS NULL` (`_with_author` de les sortides, `get_by_id` i `list_by_event` de les publicacions), de manera que el detall, editar, esborrar i unir-s'hi donen 404 i no surten als llistats.
- Missatges: `ChatMessage` i `DirectMessage` porten `hidden`; l'historial, els directes i l'últim missatge de les sales responen `hidden: true` i `text: ""`; la llista de converses, `last_message_hidden` i `last_message_preview: ""`. Els frames del WebSocket no canvien.
- `ReportableContent.find` no troba un contingut ja ocultat (404).
- OpenAPI i `schema.d.ts` regenerats; l'app compila amb el camp nou (`hidden: false` als missatges en directe i als fixtures).
- Mutation testing del domini canviat (mutmut, `reports`): 93,18 % (277 morts, 23 supervivents, 37 timeouts). Stryker en local va esgotar el temps a la primera passada de tota la suite; els 2 mutants de la PR (`hidden: false`) els maten `directMessages.test.ts` i `useRoomLive.test.tsx`.
- Verificació en local: 4.067 tests del backend (integració inclosa) i 3.485 del frontend en verd, diff-cover 100 % (40 línies), ruff, mypy, lint-imports, eslint i typecheck.

## Errors trobats

- [[2026-12-03-tg-740-insert-amb-el-camp-hidden]]
- [[2026-12-03-tg-740-frames-esperats-amb-model-dump]]
- [[2026-12-03-tg-740-camp-nou-obligatori-al-frontend]]

## Decisions preses

Decisions de Manel (03/12/2026), sense ADR nova (amplien TG-80):

- Columna `hidden_at` a cada contingut; ningú, tampoc l'autora, no veu una sortida o publicació ocultada.
- Missatges amb `hidden: true` i text buit; l'app escriu l'avís traduït.
- Un contingut ocultat no es pot tornar a denunciar.
- Ocultar va dins la transacció de resoldre (no és un segon port), perquè una denúncia revisada no deixi mai el contingut visible.

## Canvis al vault

- [[api]]: contracte del contingut ocultat i de `PATCH /api/admin/reports/{id}`.
- [[model-de-domini]]: `hides_content`, `hidden_at` i `hidden`.

## Pendent / següents passos

- [x] PR 2 (apilada, `feature/TG-740-ocultar-app`): «Missatge ocultat per moderació» (`chat.message.hidden`, ca/es/en) a la bombolla, a l'últim missatge de la llista de sales i a la de converses (amb «Tu:» si era meu); la bombolla d'un missatge ocultat no ofereix «Denunciar» (tasca #825).
- [x] La sala de xat d'una sortida ocultada: tancada arran de la review ([[2026-12-04-tg-740-review-backend]]).
- [ ] Fora d'abast: la imatge d'una publicació ocultada (TG-96) es queda al disc.

## US de Taiga

- TG-740
