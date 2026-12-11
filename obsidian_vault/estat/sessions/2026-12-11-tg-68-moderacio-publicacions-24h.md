---
titol: "Sessió 2026-12-11 · TG-68: moderació de les publicacions de 24 h (TG-839)"
tipus: sessio
estat: vigent
data: "2026-12-11"
us: ["TG-68"]
font: "Tasca TG-839 de Taiga; branca feature/TG-68-moderacio-publicacions-24h des de develop (backend i frontend de TG-68 ja fusionats: #276 i #277)"
etiquetes: [sessio, moderacio, stories, backend]
---

# Sessió 2026-12-11 · TG-68: moderació de les publicacions de 24 h (TG-839)

## Objectiu

Criteri 3 de TG-68: la foto nova entra a la cua de TG-81 i s'avalua només per la imatge. Era la tasca que encara quedava de la US, bloquejada fins ara per TG-81.

## Què s'ha fet

- `refactor:` el `StoryStatus` provisional passa a ser el `ModerationStatus` compartit; s'han regenerat `openapi.json` i `schema.d.ts`.
- `ContentKind.STORY`. `ModerationTarget.text` ara és opcional, però el model exigeix text o imatge. Si no hi ha text, el worker salta `evaluate_text`, i davant d'un objectiu buit és fail-closed (`flagged`).
- `EventStory.apply_verdict(verdict, *, now)`: una publicació caducada ignora el veredicte.
- `SqlStoryRepository.create` encua `('story', id, 1)` en la mateixa transacció. Nou adaptador `SqlModeratedStories`, registrat a `build_moderated_content`.
- Migració `fb3bfbf37a59`: s'afegeix `story` al `CHECK` de `moderation_queue.content_type`; el *downgrade* esborra abans els elements `story`.
- Verificació: ruff, mypy, import-linter (21 contractes), 4527 tests en verd (unitaris i integració relacionada), `diff-cover` 100 %, `mutmut` 97 %. L'únic mutant que sobreviu és a `retry_delay`, preexistent i equivalent.

## Decisions preses

- Substituir ara `StoryStatus` per `ModerationStatus` (opció «a», aprovada per la persona responsable).
- No fer l'avís en directe a l'app: la trama `moderation.status` de tipus `story` s'envia, però l'app la descarta i l'estat es veu en recarregar.
- Review de la PR #299: amb la moderació apagada a producció, les fotos s'aproven sense avaluar. Risc acceptat per la persona responsable (opció «A»): es tracten igual que les publicacions; queda anotat a [[model-de-domini#Publicacions de 24 h (implementat al backend)]].
- Cap ADR nova: s'han seguit els passos de [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]], que s'ha actualitzat.

## Canvis al vault

- [[model-de-domini]], [[moderation]] i [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]].
- Error registrat: [[2026-12-11-tg-839-tests-de-la-cua-per-tots-els-tipus]].

## Pendent / següents passos

- [ ] La persona fa els commits (`refactor:`, `test:` i `feat:`), obre la PR cap a `develop` i aconsegueix l'aprovació d'una altra persona.
- [ ] Tancar la tasca TG-839 i moure TG-68 a Ready for test a Taiga.

## US de Taiga

- TG-68 (tasca TG-839)
