---
titol: "Sessió TG-937: auditoria de controls"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-937"]
font: "Pla aprovat TG-937 i decisions confirmades per Uri"
etiquetes: [sessio, frontend, accessibilitat, responsive, testing]
---

# Sessió 2026-12-16 · Auditoria de controls TG-937

## Objectiu

Revisar i simplificar els controls de l'app mòbil i del panell d'administració segons TG-937, amb les decisions confirmades per Uri. Les captures de les pantalles canviades queden adjuntes a aquesta nota i a les tres PR apilades.

## Decisions confirmades

1. **Back predictiu d'Android:** activar-lo.
2. **Filtres d'Agenda i Mapa:** compartir categoria, dates i ubicació propera.
3. **Sol·licitud d'ubicació:** esperar que la persona premi «Utilitza la meva ubicació».
4. **Filtres de moderació i denúncies:** selecció única, «Tots» o una categoria.
5. **Tancar el compositor:** un únic control «Cancel·la».
6. **Sortir amb canvis d'una sortida:** demanar confirmació abans de descartar-los.
7. **Idioma i tancament de sessió a l'admin:** disponibles en totes les rutes d'administració.
8. **Tornar al panell:** utilitzar una icona de casa amb nom accessible.
9. **Favorit al detall de l'esdeveniment:** conservar el control per seguir-lo també al detall.
10. **Text alternatiu de l'APOD:** afegir el context «Imatge astronòmica del dia».
11. **Avís de pendents sense connexió:** separar l'anunci d'estat del botó d'acció.
12. **Nom accessible de suspendre usuari:** si el nom té fins a 24 caràcters, incloure'l; per sobre d'aquesta llargada, usar el text localitzat «Suspèn usuari». El text visible continua sent «Suspèn».

## Ajustos directes

- Agenda comprovada a 320×640: la barra inferior no tapa els filtres ni l'última fila.
- Files de sortides amb alçada mínima de 48 dp; el nom accessible no duplica l'organitzador.
- Panell de supervisió d'esdeveniments amb semàntica de llista.
- Panell expandit del mapa comprovat a 320×640: els filtres i el botó d'ubicació continuen accessibles.
- Es conserven les etiquetes visibles dels formularis, filtres i accions sensibles.

## Implementació

- Agenda i Mapa comparteixen estat de filtres. La petició de permisos d'ubicació s'inicia només des del control explícit.
- L'admin manté idioma, tancament de sessió i accés al panell en totes les rutes; moderació i denúncies utilitzen selecció única.
- El compositor té una única sortida «Cancel·la». El formulari d'una sortida protegeix els canvis en la navegació del navegador, el botó visible de tornar i el botó enrere d'Android.
- Les files de sortides i les accions d'usuari tenen noms accessibles contextuals; si el nom de compte supera 24 caràcters, l'acció de suspensió usa l'etiqueta localitzada genèrica. APOD i pendents offline exposen context i acció per separat.
- El `role="status"` dels pendents offline roman muntat i anuncia el text condicionalment; la còpia visual usa `typography.body` i `colors.text.primary`.
- En resoldre el conflicte amb develop a la PR #349 s'ha conservat la ruta de resum d'esdeveniment introduïda per TG-950 juntament amb els filtres compartits de TG-937.

## Captures

### Agenda i mapa

![[assets/tg-937-agenda-320x640.png]]
![[assets/tg-937-agenda-row-320x640.png]]
![[assets/tg-937-map-expanded-320x640.png]]
![[assets/tg-937-map-expanded-bottom-320x640.png]]

### Administració

![[assets/tg-937-admin-shell-users.png]]
![[assets/tg-937-admin-moderation.png]]
![[assets/tg-937-admin-reports.png]]
![[assets/tg-937-admin-supervision.png]]
![[assets/tg-937-admin-supervision-events.png]]

### Publicacions, sortides i APOD

![[assets/tg-937-composer-cancel.png]]
![[assets/tg-937-outing-discard-confirmation.png]]
![[assets/tg-937-outings-row-48dp.png]]
![[assets/tg-937-apod-accessibility.png]]
![[assets/tg-937-event-follow-detail.png]]
![[assets/tg-937-pending-notice.png]]

## Verificació

- PR #349, després de resoldre el conflicte: 156 tests de tres suites d'Agenda i Mapa passen a Docker; ESLint i `tsc --noEmit` passen.
- PR #350: 166 tests de sis suites admin passen a Docker; ESLint i `tsc --noEmit` passen. Després del canvi del nom accessible, la suite de localitzacions passa amb 515 tests.
- PR #352: les quatre suites afectades pels canvis recents passen a Docker (42 tests); ESLint, `tsc --noEmit` i l'export web d'Expo passen.
- Mutació frontend sobre el diff de TG-937: 80% (150 mutants), superior al mínim del 70%.
- La CI completa està en curs sobre els darrers commits de #350 i #352; registrar-ne el resultat quan acabi.

## PRs i Taiga

- [PR #349 — Agenda i Mapa](https://github.com/pes2627q1-21-gei-upc/perseida/pull/349)
- [PR #350 — Administració](https://github.com/pes2627q1-21-gei-upc/perseida/pull/350)
- [PR #352 — Publicacions i sortides](https://github.com/pes2627q1-21-gei-upc/perseida/pull/352)
- Les PR continuen apilades i no s'han fusionat.
- Issue [TG-937](https://tree.taiga.io/project/alexga03-astronomia-pes/issue/937): «Ready for test».
