---
titol: "Review de les PR #320 i #321 (TG-867)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-867"]
font: "Conversa de review de les PR #320 i #321; commits de feature/TG-867-layout-filtres i feature/TG-867-favorits-mapa"
etiquetes: [sessio, tg-867, review]
---

# Sessió 2026-12-14 · Rebre review de la pila TG-867

## Objectiu

Rellegir les converses de les PR #320 i #321, aplicar les correccions acordades i tornar les branques a la pila.

## Què s'ha fet

- PR #320: la nota d'arquitectura actualitza la data, afegeix TG-867 i documenta que la barra del mapa ocupa tota la columna mentre el contingut respecta les safe areas.
- PR #321: s'han afegit proves i correccions per estabilitzar els arrays dels marcadors, resoldre les fitxes per id, desplaçar els filtres avançats i anunciar a iOS els errors de subscripció.
- La review del panell buit «Sortides» + «Favorits» és intencionada perquè les sortides no són esdeveniments seguits. La causa de TG-97 continua indeterminada; la nota es manté `obert`.
- Els tests funcionals originals van precedir el `feat:`. El commit `5d189bb0` va afegir assertions després del `feat:` en revisar Stryker; no s'ha reescrit l'historial. El nou test de regressió també precedeix el seu `fix:`.
- S'ha rebasat la branca superior sobre #320 i s'ha pujat el stack. Les respostes s'han publicat a les dues PR, sense marcar converses com a resoltes.

## Verificació

- En Docker, `pnpm exec tsc --noEmit` i `pnpm lint`: passen.
- En Docker, les proves enfocades a les regressions: 2 suites i 6 tests passen.
- `pnpm test --coverage --ci` no ha acabat bé en aquest entorn: Jest informa d'un worker acabat amb `SIGKILL`; abans també hi havia aparegut un timeout de 30 s. No s'ha obtingut un resum complet de cobertura.
- Playwright a 440×956 px: el panell fa 440 px d'ample, el document no té overflow horitzontal ni vertical i «Favorits» és visible al final dels filtres.
- Playwright a 390×720 px: la llista avançada té 324 px de viewport i 369 px de contingut, amb scroll intern; després del scroll, «Favorits» continua dins del viewport.
- El detector Impeccable no retorna cap avís per als dos fitxers frontend modificats.
- Després del push, GitHub encara no ha publicat checks per aquestes dues branques.

## Decisions

- Els marges laterals compten dins del criteri visual; el vidre arriba a la vora de la columna i el padding de safe area es manté al contingut.
- No s'ha creat cap entrada a Taiga.
- No s'han marcat converses de review com a resoltes.

## Canvis al vault

- [[frontend]]
- [[2026-12-14-tg-867-supervivents-mutations-mapa]]
- [[2026-12-14-tg-97-fallada-intermitent-minigame-ci]]
- [[2026-12-14-tg-867-filtres-i-favorits-mapa]]

## Pendent / següents passos

- Comprovar que GitHub inicia la CI de #320 i #321 després de l'últim push.
- Esperar una nova review/aprovació humana abans de fusionar.

## US de Taiga

- TG-867
