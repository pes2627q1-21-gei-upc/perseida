---
titol: "TG-75: el recordatori es declarava no disponible amb la cache, sense revalidar"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-75"]
font: "Review de la PR #209 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/MapScreen.reminder.test.tsx::revalidates cached events and opens a reminder when the event is newly available"
commit: "a64c016d"
llico: cap
etiquetes: [error-testing]
---

# TG-75: el recordatori es declarava no disponible amb la cache, sense revalidar

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un recordatori d'un esdeveniment publicat després de carregar el mapa mostrava «Aquest esdeveniment ja no està disponible», tot i que l'esdeveniment existia.

## Causa

`useReminderEvent` decidia amb les llistes que ja eren a la cache de TanStack Query; una cache antiga no coneix els esdeveniments nous.

## Correcció

Abans de declarar-lo no disponible es fa `refetch()` de les llistes d'actius i propers, i només una resposta correcta decideix. Mentre es comprova hi ha l'estat `checking` (`a64c016d`, amb el `test:` `3a890420` abans).

## Test de regressió

`MapScreen.reminder.test.tsx`: «revalidates cached events and opens a reminder when the event is newly available».

## Lliçó

Cap de nova: una absència a la cache no prova que l'esdeveniment no existeixi; cal revalidar abans de dir-ho.
