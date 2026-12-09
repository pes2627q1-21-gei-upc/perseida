---
titol: "L'avís a l'autora no descartava el veredicte d'una versió anterior de la publicació"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-81"]
font: "TG-81 (#712); branca feature/TG-81-moderation-api, review de reviewer-arquitectura (cicle D)"
fase: review
capa: backend
regressio: "backend/tests/integration/moderation/test_status_notifier.py (test_tg81_status_an_old_verdict_of_a_resolved_post_is_told_to_nobody)"
commit: "555ba69b"
llico: cap
etiquetes: [error-testing, moderacio]
---

# L'avís a l'autora no descartava el veredicte d'una versió anterior de la publicació

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la review es va veure que, si el worker resolia un element d'una versió anterior d'una publicació que ja estava resolta, `PubSubModerationStatusNotifier` enviava igualment a l'autora l'estat actual de la publicació, com si fos el veredicte d'aquell element.

## Causa

L'adaptador només descartava el contingut esborrat o `pending`. No comparava `item.version` amb la versió de la publicació, com sí que fa `SqlModeratedContent.load`.

## Correcció

Si la publicació no hi és o la seva versió no és la de l'element, l'adaptador no envia res. Els missatges sempre són de la versió 1.

## Test de regressió

`backend/tests/integration/moderation/test_status_notifier.py::test_tg81_status_an_old_verdict_of_a_resolved_post_is_told_to_nobody`.

## Lliçó

Cap canvi de skill. Un adaptador que actua sobre un element de la cua ha d'aplicar el mateix criteri de versió que `SqlModeratedContent.load`. Vegeu [[moderation#Avís del veredicte a l'autora (TG-81, tasca 6/8)]].
