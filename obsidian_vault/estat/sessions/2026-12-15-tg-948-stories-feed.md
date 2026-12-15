---
titol: "TG-948 · Stories a la part superior del feed"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-948"]
font: "Pla aprovat per TG-948"
etiquetes: [sessio, frontend, feed, stories, accessibilitat]
---

# Sessió 2026-12-15 · TG-948 Stories al feed

## Objectiu

Afegir al feed principal una safata horitzontal de stories actives, inspirada en la referència de composició enviada per la persona i integrada amb Frutiger Cosmo.

## Què s'ha fet

- La pantalla principal carrega les stories dels esdeveniments actius amb el hook i els contractes existents. La safata queda abans de l'APOD i de les publicacions.
- Es reutilitzen `StoryBubble` i `StoryViewer`; la safata desapareix quan no hi ha stories visibles.
- Es filtren les stories caducades amb el rellotge determinista i s'ordenen per caducitat més recent.
- Les consultes a l'API existent es limiten a quatre simultànies, mantenint les stories de tots els esdeveniments actius.
- Els noms accessibles, els estats de moderació i les stories vistes reutilitzen les traduccions ca/es/en existents.
- No s'han afegit endpoints, dependències ni canvis al backend.
- Revisió d'arquitectura: l'única observació demanava limitar el pic de consultes per esdeveniment. Es va tancar amb concurrència quatre i un test per sis esdeveniments.

## Evidència visual

Playwright va obrir l'app Expo executada amb Docker. Les respostes d'API es van simular per validar els estats, a CSS viewport de 413 × 921 px i DPR 3,1.

- Amb sis stories: quatre bubbles completes i la següent parcial; ample del document 413 px.

![[assets/tg-948-pixel10pro-active.png]]

- Visor existent obert des de la safata.

![[assets/tg-948-pixel10pro-viewer.png]]

- Sense stories: la safata no apareix i l'ample del document continua sent 413 px.

![[assets/tg-948-pixel10pro-empty.png]]

## Verificació

- Docker: `pnpm test --runInBand` — 466 suites, 6.445 tests aprovats.
- Docker: cobertura focalitzada en els quatre fitxers de producció modificats — 99,09 % de sentències, 96,42 % de branques, 97,82 % de funcions i 99,02 % de línies. Els tres mòduls de stories nous tenen 100 %.
- Docker: `pnpm typecheck` i `pnpm lint` — aprovats.
- Docker/Stryker: 95,00 % sobre 100 mutants (llindar 70 %); hi va haver un mutant amb timeout.
- Playwright: safata, overflow, visor/tancament i absència de safata buida verificats a 413 × 921.
- Els tests imprimeixen warnings de React `act()` i, al final, Jest avisa de handles oberts després d'haver informat els tests aprovats.

## TDD i commits

Els tests van quedar en commits `test:` abans dels commits `feat:` corresponents. El recompte real de mutants és inferior a 400; s'ha mantingut una sola branca/PR.

## Taiga i PR

- TG-948 s'ha refinat amb criteris comprovables i tres subtasques que sumen 8 SP.
- La US roman en curs; no s'ha marcat com a Done.
- Les crides a Taiga per tancar les subtasques fallen amb «project not found»; els estats no s'han pogut actualitzar.
- PR [#346](https://github.com/pes2627q1-21-gei-upc/perseida/pull/346), cap a `develop`, assignada a Uri i amb cinc revisors habituals. La CI i la review estan pendents; no s'ha fusionat.

## Notes relacionades

- [[../errors/2026-12-15-tg-948-mock-events-hook]]
- [[../errors/2026-12-15-tg-948-stryker-corepack-path]]
- [[../errors/2026-12-15-tg-948-stryker-event-hook-mock]]
- [[../errors/2026-12-15-tg-948-mutation-threshold]]
- [[../errors/2026-12-15-tg-948-playwright-stryker-race]]
- [[../errors/2026-12-15-tg-948-seen-story-async-test]]
