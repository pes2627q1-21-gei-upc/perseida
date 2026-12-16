---
titol: "Sessió 2026-12-02: l'Agenda obre la fitxa de l'esdeveniment (TG-671)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-671"]
font: "Issue TG-671 a Taiga; branca feature/TG-671-agenda-obre-detall"
etiquetes: [sessio, frontend, accessibilitat]
---

# Sessió 2026-12-02 · L'Agenda obre la fitxa de l'esdeveniment

## Objectiu

A la pestanya Agenda (`EventsScreen`), que tocar una fila de «Tots» o «Meus» obri la mateixa fitxa (`EventSheet`) que s'obre des del mapa, sense que l'estrella de seguiment l'obri i sense perdre els filtres ni l'scroll en tancar-la.

## Què s'ha fet

- **`EventRow`:** amb `onPress`, la part dels detalls és un botó (rol, nom complet, pista `events.sheet.openHint`, `minHeight: touch.min` i anell de focus `focusRingShadow`). L'estrella n'és germana, no és dins seu, de manera que tocar-la no obre la fitxa. La llista del mapa (`EventList`) també guanya l'objectiu tàctil i el focus visible.
- **`EventsScreen`:** desa l'esdeveniment triat i mostra `EventSheet` en `Modal` en pantalla estreta i en panell lateral en pantalla ampla. Els dos depenen de `useIsFocused`. La `FlatList` no canvia de lloc a l'arbre, i per això en tancar la fitxa es mantenen els filtres i l'scroll. El panell lateral deixa marge inferior per al tab bar flotant.
- **`useEventSheetActions`:** les quatre navegacions de la fitxa, que abans eren a `map.tsx` i ara comparteixen el mapa i l'Agenda.
- TDD: dos commits `test:` abans del `feat:`, i després un altre parell `test:` + `fix:` per la troballa de la review.

## Decisions preses

Cap ADR nova. Decisió de la persona (aprovació del pla): extreure el hook compartit en lloc de duplicar les navegacions. A la review, l'agent va decidir muntar el panell lateral només mentre la pestanya és a sobre, perquè no agafi l'Escape ni el botó enrere de les pantalles de sobre. El mapa hi té el mateix risc, però ve de més enrere i no s'ha tocat.

## Canvis al vault

- [[frontend]]: la llista de l'Agenda ja obre la fitxa (secció TG-51).
- Errors: [[2026-12-02-tg-671-modal-no-visible-fora-de-l-arbre]] i [[2026-12-02-tg-671-commits-amb-crlf]].

## Pendent / següents passos

- [ ] Prova manual en dispositiu i web: que l'scroll es mantingui en tancar la fitxa, el focus de retorn en pantalla ampla i el botó enrere d'Android amb una tauleta.
- [ ] PR cap a `develop`, aprovada per una persona que no sigui l'autora; CI (Stryker sobre 81 mutants; en local la prova inicial fa timeout) i SonarQube.
- [ ] Proposar a l'equip `* text=auto eol=lf` a `.gitattributes` (tercera vegada que passa el CRLF).
- [ ] Troballes baixes de la review que no s'han fet: l'estrella no té anell de focus (ve de TG-53), i la fitxa guarda una còpia de l'esdeveniment en lloc de l'id.
- [ ] Tancar TG-671 a Taiga quan es fusioni.

## US de Taiga

- TG-671
