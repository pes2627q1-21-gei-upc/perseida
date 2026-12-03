---
titol: "Sessió 2026-12-02: review de l'stack de denúncies (TG-80, PR #200, #201 i #202)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-80"]
font: "Reviews de les PR #200, #201 i #202 (stack de gh stack); Taiga TG-80 (criteri 3) i tasques TG-735 i TG-736; decisions de Raquel (02/12/2026)"
etiquetes: [sessio, review, frontend, accessibilitat, tdd]
---

# Sessió 2026-12-02 · Review de l'stack de denúncies

Continuació de [[2026-12-01-tg-80-denuncies-cua-i-app]].

## Objectiu

Atendre la review de les tres PR de l'stack de TG-80 (skill `rebre-review`).

## Què s'ha fet

- **PR #201 (cua del panell):** el context de la fila («denúncia de Sortida per Assetjament») passa de l'`accessibilityHint` al nom accessible dels botons «Revisada» i «Descartada». S'ha comprovat renderitzant amb react-native-web 0.21.4: el hint no arriba a l'HTML. `QuietButton` accepta `accessibilityLabel`. Commits `test:` en vermell i `fix:`, a la branca `feature/TG-80-cua-panell`; l'stack s'ha rebasat en cascada.
- **PR #202, punt 3 (el «⋯» del xat, amagat al web):** no s'aplica. React-native-web 0.21.4 ignora `accessibilityElementsHidden` i `importantForAccessibility`, així que l'HTML no porta `aria-hidden`. El botó «Més accions» és al Tab i al lector, i és el camí per denunciar al web. Documentat a [[frontend]].
- **PR #200, preguntes:** el `UNIQUE` per persona i contingut també impedeix tornar a denunciar després d'un «descartada», i és volgut (criteri 3 de TG-80; documentat a [[model-de-domini]]). L'stack es fusiona sencer perquè `develop` no quedi amb codis sense textos al catàleg.

- **PR #200, segona review (seguretat, ALTA):** `_chat_message` buscava el missatge només per id, i la resposta de `POST /api/reports` en retornava l'extracte. Ara cal subscripció a l'esdeveniment o participació a la sortida, la mateixa regla que el xat, i si no hi ha accés es dona el mateix 404. Commits `b9f0264b test(reports)` en vermell i `5fdb37b7 fix(reports)` a `feature/TG-80-denuncies-backend`, i l'stack s'ha rebasat en cascada. Error registrat a [[2026-12-02-tg-80-extracte-de-xat-sense-comprovar-acces]].
- **PR #202, tercera review (accessibilitat, MITJANA):** els motius de `ReportDialog` s'anunciaven com a `checkbox` en una elecció única. `GelChip` accepta `role="radio"` (per defecte `checkbox`, els altres usos no canvien) i el grup passa a `radiogroup`. Commits `2b1b873c test(reports)` en vermell i `d0f2474e fix(reports)` a `feature/TG-80-denunciar-app`. El filtre de tipus de la cua es queda amb `checkbox`: s'hi pot desmarcar el xip.

## Decisions preses

Cap ADR nova. Decisions de la persona:

- Context dels botons de resoldre al nom accessible, que comença pel text visible (WCAG 2.5.3), i no amb `aria-describedby`.
- **Tres desordres de TDD ([[0028-tdd-estricte-i-politica-de-testing-avancada|ADR-0028]])**, primer anotats com a excepcions i **corregits el 03/12** reordenant els commits de la PR #202 (vegeu [[2026-12-03-tg-80-rebre-review-202]]). Ara cada `test:` va abans del seu `feat:`/`fix:` i és vermell:
  1. `e09af634 test(reports)` (el focus del camp de detalls de `ReportDialog`) va abans de `f1ebcc03 feat(reports)`.
  2. `7e6cea82 test(chat)` (els tests de la bombolla amb el botó «Més accions») va abans de `e26af093 feat(chat)`.
  3. `96ffb3df test(reports)` (els quatre tests que consulten el motiu com a ràdio) va abans de `d0f2474e fix(reports)`.
- El límit d'escriptura de `POST /api/reports` queda fora de TG-80 (vegeu [[api]]).

## Canvis al vault

- [[model-de-domini]]: el `UNIQUE` també després de resoldre és volgut.
- [[frontend]]: nom accessible dels botons de la cua i comportament del «⋯» del xat al web.
- [[frontend]]: `GelChip` amb `role="radio"` i els motius de `ReportDialog` com a grup de ràdio; surt dels límits coneguts.
- [[2026-12-01-tg-80-denuncies-cua-i-app]]: les excepcions de TDD.
- [[model-de-domini]] i [[api]]: el 404 de `POST /api/reports` també cobreix els missatges de xat d'una sala sense accés.
- [[2026-12-02-tg-80-extracte-de-xat-sense-comprovar-acces]]: error nou (fase `review`).

## Pendent / següents passos

- [ ] Publicar els canvis (`gh stack push`) i les respostes a les reviews, quan la persona ho decideixi.
- [ ] Crear a Taiga la tasca o US de seguiment del límit d'escriptura de `POST /api/reports` (no l'escriu cap agent).
- [ ] El `retryHint` de `StatusPanel` té el mateix problema que el hint dels botons al web (existia abans de TG-80): tasca a part.
- [ ] Passar TG-735 i TG-736 a Ready for test en tancar la review.

## US de Taiga

- TG-80 (tasques TG-735 i TG-736)
