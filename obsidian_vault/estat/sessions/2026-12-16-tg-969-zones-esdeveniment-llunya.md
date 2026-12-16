---
titol: "Sessió 2026-12-16 · TG-969 zones d'un esdeveniment que no es veu des d'aquí"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-969"]
font: "Issue #969 de Taiga (creada en aquesta sessió) i decisions de Manel del 16/12/2026"
etiquetes: [sessio, frontend, zones-observacio, bugfix]
---

# Sessió 2026-12-16 · Zones d'un esdeveniment que no es veu des d'aquí (TG-969)

## Objectiu

Manel va veure que la pantalla de zones donava puntuacions altes encara que l'esdeveniment fos a milers de km i no es pogués veure des d'aquí.

## Causa

No és un error del càlcul: les zones es busquen al voltant de la posició de la persona (radi de 100 km, comprovat amb la consulta de proximitat a PostgreSQL des de Nova York, que no en torna cap) i la puntuació de TG-71 ([[contracte-zones-recomanades]]) només pesa la nuvolositat, el Bortle i la distància a la persona. Ni el botó «Zones» ni la puntuació miren on passa l'esdeveniment.

## Decisions (Manel)

- Avisar a la pantalla i amagar les puntuacions, en lloc d'amagar el botó o canviar el contracte del backend.
- Els esdeveniments sense ubicació (`location: null`) es veuen des de qualsevol lloc: cap avís.
- Llindar únic de 500 km (radi per defecte de l'API d'esdeveniments) per a totes les categories; afinar-lo per categoria seria una altra issue.

## Canvi

Detall a [[frontend#Zones d'observació recomanades (TG-72)]]: `zones/eventInSight.ts` (`isEventOutOfSight`, `EVENT_SIGHT_RADIUS_KM`), avís `zones.outOfSight` (ca, es, en) sota el títol de `ZonesScreen` i `showScores`/`showScore` a `ZoneList`/`ZoneRow`. TDD: `test:` (1670cc16) abans del `feat:` (91ee8a30).

## Verificació

- Jest de `zones`, `shared/i18n` i el resum de l'esdeveniment: 16 suites i 231 tests en verd. `tsc --noEmit` i ESLint de `zones`, nets.
- Pendent: provar-ho a l'app (web i mòbil).

## Review de la PR #356 (Raquel)

- **[ALTA]** El lloc de l'esdeveniment només es buscava entre els del mapa (actius i propers 30 dies): un esdeveniment d'aquí a 45 dies obert des del resum no avisava. Ara el lloc surt de `useEventSummary` (la cache del resum primer). Per decisió de Manel, a la mateixa PR també el títol i l'hora de la previsió (`useObservationTime`), que tenien el mateix límit des de TG-72.
- **[MITJANA]** L'avís no s'anunciava: ara és una regió viva `polite` i s'anuncia a iOS amb `useAnnounceOnIos`, fora del header.
- **[MITJANA]** `data` de [[frontend]] actualitzada.
- TDD: `test:` (53b9d6ec) abans del `fix:` (98104b23). Jest de `zones` i `useEventSummary`: 113 tests en verd; `tsc` i ESLint, nets.
