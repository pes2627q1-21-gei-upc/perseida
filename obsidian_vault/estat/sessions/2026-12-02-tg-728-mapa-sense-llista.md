---
titol: "Sessió 2026-12-02: el mapa sense selector Mapa | Llista (TG-728)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-728"]
font: "Issue TG-728 a Taiga; branca feature/TG-728-mapa-sense-llista (stack sobre TG-671)"
etiquetes: [sessio, frontend, mapa]
---

# Sessió 2026-12-02 · El mapa sense selector Mapa | Llista

## Objectiu

Ara que l'Agenda obre la fitxa (TG-671, [[2026-12-02-tg-671-agenda-obre-la-fitxa]]), treure de la pantalla del mapa el selector «Mapa | Llista», la vista de llista i el botó «Veure la llista».

## Què s'ha fet

- **Stack:** la branca surt de `feature/TG-671-agenda-obre-detall`. Si TG-728 entrés abans que TG-671, la fitxa dels esdeveniments sense ubicació no seria accessible enlloc.
- **`map.tsx`:** el mapa és l'única vista. Fora l'estat `view`, `EventList`, `hiddenLayerProps` i l'alçada de la barra.
- **`MapControls`:** només el filtre. **`MapStatus`:** l'estat «cap té ubicació» porta a l'Agenda (`onShowAgenda` → `router.push('/events')`, text «Veure l'Agenda» / «Ver Eventos» / «See Events», com la pestanya).
- **Esborrat:** `EventList`, `OutingRow`, `hiddenLayer` (i els seus tests), la prop `onLayout` de `MapTopBar` i les claus i18n `events.view`, `events.list` i `events.empty.showList`.
- TDD: un commit `test:` i després el `feat:`. Stryker: 7 mutants i 71,43 %.

## Decisions preses

Cap ADR nova. Decisió de la persona: l'estat «cap té ubicació» té un botó cap a l'Agenda, no només el missatge. L'alternativa accessible al mapa (revisió de la PR 119) passa a ser la llista de l'Agenda. Les sortides sempre tenen ubicació (camp obligatori), així que totes són al mapa i a `/outings`.

## Canvis al vault

- [[frontend]]: secció del mapa (TG-52), amb una sola vista.
- Error: [[2026-12-02-tg-728-test-que-no-compila]].

## Pendent / següents passos

- [ ] PR apilada sobre la de TG-671 (#211), aprovada per una persona que no sigui l'autora; CI i SonarQube.
- [ ] Prova manual: estat «cap té ubicació» amb el filtre Actius i el botó cap a l'Agenda.
- [ ] Troballa baixa de la review que no s'ha fet: el test del filtre Futurs no distingeix Futurs de Tots, perquè els fixtures no tenen cap esdeveniment actiu amb ubicació.
- [ ] Tancar TG-728 a Taiga quan es fusioni.

## US de Taiga

- TG-728
