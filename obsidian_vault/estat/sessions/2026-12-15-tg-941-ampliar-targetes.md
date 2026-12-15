---
titol: "Sessió TG-941: ampliar les targetes de Logros i Perfil"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-941"]
font: "Pla aprovat TG-941; prova directa amb APK E2E al Pixel 10 Pro"
etiquetes: [sessio, frontend, responsive, testing, android]
---

# Sessió 2026-12-15 · Ampliar les targetes de Logros i Perfil

## Objectiu

Corregir l'amplada limitada de les targetes a Logros i Perfil, mantenint un marge lateral petit i una amplada llegible en pantalles grans.

## Què s'ha fet

- Canviat el límit d'amplada dels contenidors de les dues pantalles de `breakpoints.phone` (390 px) a `readingMaxWidth` (720 px). El gutter existent de `spacing.md` (16 px) es conserva.
- Afegides proves de regressió a les dues pantalles. El commit `05fce484` les introdueix abans del canvi; fallen abans del fix perquè el límit és 390 px.
- Aplicat el canvi al commit `f8234f16` i pujada la branca `feature/TG-941-tarjetas-ancho`.
- Compilat una APK E2E release ARM64 amb l'API E2E efímera i login de prova; instal·lada al Pixel 10 Pro per comprovar les pantalles amb el codi de la branca.
- A Logros, les targetes de progrés ocupen 995 px dels 1080 px de pantalla. A Perfil, la targeta d'identitat i la de fites ocupen 994 px. El marge és d'uns 43 px per costat (aprox. 16 dp), sense tocar les vores.

## Verificació al Pixel 10 Pro

Resolució capturada: 1080 × 2410 px, densitat 420 dpi. Dades de prova de l'entorn E2E (`user@example.test`), sense dades de producció.

### Logros

![[estat/sessions/assets/2026-12-15-tg-941-logros-pixel10pro.png]]

### Perfil

![[estat/sessions/assets/2026-12-15-tg-941-perfil-pixel10pro.png]]

## Decisions preses

- Cap canvi d'arquitectura ni decisió que requereixi ADR. S'utilitza l'amplada màxima de lectura ja compartida pel frontend.
- L'APK i l'API de prova provenen de l'entorn E2E aïllat; no s'han fet servir dades de producció.

## Verificacions

- Vermell TDD al Pixel/Docker: 2 suites fallaven pels límits rebuts de 390 px; 41 altres proves passaven.
- Verd al Docker: 2 suites, 43 proves correctes.
- `pnpm typecheck`, Prettier i ESLint sobre els quatre fitxers modificats: correctes.
- APK E2E release ARM64 compilada en Docker, instal·lada i oberta al Pixel 10 Pro; login de prova, Logros i Perfil comprovats visualment.
- `stay_on_while_plugged_in` restaurat a `0` segons la petició; el valor inicial abans de la sessió era `15`.

## Canvis al vault

- [[assets/2026-12-15-tg-941-logros-pixel10pro.png]]
- [[assets/2026-12-15-tg-941-perfil-pixel10pro.png]]
- Aquesta nota de sessió.

## Pendent / següents passos

- La PR cap a `develop` inclou les dues captures del Pixel tant en aquesta nota com al text de la PR. No s'ha fusionat.
- Esperar CI i revisió d'una persona diferent de l'autora.

## US de Taiga

- TG-941 — `Ready for test`.
