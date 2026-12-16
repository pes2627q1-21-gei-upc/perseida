---
titol: "TG-361 · Maestro encara esperava el modal antic d'esdeveniment"
tipus: error-testing
estat: corregit
data: "2026-12-16"
us: ["TG-361"]
font: "Run E2E mobile de la PR #361, `e2e-mobile-failure/events.mp4` i `logcat.txt`"
fase: roig-inesperat
capa: frontend
regressio: "frontend/.maestro/events.yaml"
commit: "2f9fb71f"
llico: cap
etiquetes: [error-testing, e2e, android]
---

# Maestro encara esperava el modal antic d'esdeveniment

## Símptoma

Després de tocar la fila de l'esdeveniment, Maestro trobava la pantalla correcta però fallava a `assertVisible: event-sheet`.

## Causa

El detall dels esdeveniments ara s'obre com a pantalla de resum i la seva estrella usa `event-subscription`. `event-sheet` correspon al modal antic i no forma part d'aquest flux.

## Correcció

La flow `frontend/.maestro/events.yaml` espera `event-subscription`, el control visible que el mateix flux toca tot seguit. El vídeo de fallada mostra la pantalla de resum i l'estrella.

## Test de regressió

El flux Maestro `frontend/.maestro/events.yaml`. La verificació remota d'aquest canvi queda en mans de la persona responsable de fer el merge.

## Lliçó

Quan una pantalla canvia de modal a ruta, actualitzar també les assercions E2E als identificadors de la pantalla nova.
