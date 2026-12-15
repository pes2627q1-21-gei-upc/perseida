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
- El render de cada foto es comparteix entre la safata del feed i la fila de l'esdeveniment (`StoryPhotoBubble`), inclosos accessibilitat, moderació i estat vist.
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

- Docker: `pnpm test --runInBand` — 466 suites, 6.445 tests aprovats abans de l'extracció del component comú.
- CI: `pnpm test --coverage --ci` — 481 suites, 6.472 tests aprovats; cobertura global frontend: 98,68 % de sentències, 96,26 % de branques, 98,1 % de funcions i 99,23 % de línies.
- Docker: cobertura focalitzada en els quatre fitxers inicials de producció modificats — 99,09 % de sentències, 96,42 % de branques, 97,82 % de funcions i 99,02 % de línies.
- Docker: `pnpm typecheck` i `pnpm lint` — aprovats.
- Després d'extreure `StoryPhotoBubble`: els tres suites afectats passen (44 tests), i `pnpm typecheck` i `pnpm lint` tornen a passar.
- CI/Stryker: 97,14 % sobre 105 mutants (98 eliminats, 4 amb timeout i 3 supervivents; llindar 70 %).
- SonarQube Cloud: Quality Gate aprovat, 100 % de cobertura de codi nou i 0 % de duplicació en codi nou.
- Playwright: safata, overflow, visor/tancament i absència de safata buida verificats a 413 × 921.
- Els tests imprimeixen warnings de React `act()` i, al final, Jest avisa de handles oberts després d'haver informat els tests aprovats.

## TDD i commits

Els tests van quedar en commits `test:` abans dels commits `feat:` corresponents. El recompte real de mutants és inferior a 400; s'ha mantingut una sola branca/PR.

## Taiga i PR

- TG-948 s'ha refinat amb criteris comprovables i tres subtasques que sumen 8 SP.
- La US roman en curs; no s'ha marcat com a Done.
- Les crides a Taiga per tancar les subtasques fallen amb «project not found»; els estats no s'han pogut actualitzar.
- PR [#346](https://github.com/pes2627q1-21-gei-upc/perseida/pull/346), cap a `develop`, assignada a Uri i amb cinc revisors habituals. CI i Quality Gate verds; pendent d'aprovació humana i de tancar subtasques a Taiga; no s'ha fusionat.
- El primer Quality Gate de Sonar va trobar un 3,4 % de línies duplicades entre les dues files de stories. La lògica comuna es va extreure a `StoryPhotoBubble`, amb test abans del canvi; la segona execució va resoldre el gate.

## Notes relacionades

- [[../errors/2026-12-15-tg-948-mock-events-hook]]
- [[../errors/2026-12-15-tg-948-stryker-corepack-path]]
- [[../errors/2026-12-15-tg-948-stryker-event-hook-mock]]
- [[../errors/2026-12-15-tg-948-mutation-threshold]]
- [[../errors/2026-12-15-tg-948-playwright-stryker-race]]
- [[../errors/2026-12-15-tg-948-seen-story-async-test]]
