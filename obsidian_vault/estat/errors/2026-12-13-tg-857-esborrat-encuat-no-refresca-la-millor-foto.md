---
titol: "Esborrar sense connexió la foto destacada no refrescava la millor foto"
tipus: error-testing
estat: corregit
data: "2026-12-13"
us: ["TG-67"]
font: "Issue TG-857, trobada a la review de la PR #286"
fase: review
capa: frontend
regressio: "frontend/src/features/posts/outbox.test.ts::post.delete also reads the best photo of its event again, like the hook (TG-857)"
commit: "6d43bb5e"
llico: cap
etiquetes: [error-testing, offline, cua]
---

# Esborrar sense connexió la foto destacada no refrescava la millor foto

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Si la publicació destacada com a millor foto s'esborrava sense connexió, continuava destacada després que la cua enviés l'esborrat.

## Causa

El hook `useDeletePost` invalida `postKeys.best` només quan l'esborrat s'envia al moment. L'executor `post.delete` de la cua només invalidava `postKeys.list`.

## Correcció

L'executor `post.delete` invalida també `postKeys.best(eventId)`.

## Test de regressió

`frontend/src/features/posts/outbox.test.ts`, cas `post.delete also reads the best photo of its event again, like the hook (TG-857)`.

## Lliçó

Cap de nova: en afegir una invalidació a un hook que pot encuar l'escriptura, cal repassar l'executor de la cua corresponent.
