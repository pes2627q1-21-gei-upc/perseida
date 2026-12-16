---
titol: "Sessió 2026-12-05: traducció del panell d'administració (TG-95)"
tipus: sessio
estat: vigent
data: "2026-12-05"
us: ["TG-95"]
font: "Taiga: TG-95 i tasques #834 i #835; decisions de Raquel (05/12/2026)"
etiquetes: [sessio, frontend, i18n, panell, accessibilitat]
---

# Sessió 2026-12-05 · Traducció del panell d'administració (TG-95)

## Objectiu

Tancar la traducció del panell (US d'auditoria): selector d'idioma a la barra, idioma de la pàgina i comprovacions automàtiques perquè cap text quedi sense traduir. Una sola PR (uns 94 mutants a Stryker).

## Què s'ha fet

- **Ja es complia** (cobert ara amb tests de guarda): textos `admin.*` sense literals, rols i estats traduïts, dates i números amb `i18n.language` i canvi d'idioma a cada secció amb la pantalla oberta.
- **Selector a la barra (#834):** `LanguageMenu` amb `placement="inline"` a `AdminShell` i `GlassPanel` amb `clip={false}`; `useStartupLanguage` a `AdminGate` perquè el panell recordi l'idioma.
- **Idioma de la pàgina:** `document.documentElement.lang` segueix l'idioma a la web (`shared/i18n`).
- **Accessibilitat:** Escape tanca el menú a la web, anell de focus al botó i a les opcions, i regió viva oculta per anunciar el canvi a la web.
- **Errors:** `errors.PUSH_UNAVAILABLE` en ca/es/en i un test que llegeix els codis de `/api/admin` de l'OpenAPI.
- **Documentació (#835):** README del frontend (ca/es/en) i [[frontend#Idiomes del panell (TG-95)]].

## Decisions (Raquel, 05/12/2026)

- La comprovació de literals inclou `features/reports` (cua de denúncies del panell).
- El panell reutilitza `useStartupLanguage`.
- El desplegable no queda retallat amb una prop `clip` a `GlassPanel` i `placement="inline"` a `LanguageMenu`.
- L'anunci del canvi a la web és una regió viva visualment oculta.
- Focus: només l'anell; el retorn del focus al botó en tancar amb Escape queda fora.

## Errors registrats

- [[2026-12-05-tg-95-desplegable-retallat-pel-vidre]]
- [[2026-12-05-tg-95-push-unavailable-sense-text]]
- [[2026-12-05-tg-95-regio-viva-visible]]

## Actualització 2026-12-07

Fusionat `develop` a la branca de la PR #256: un sol conflicte, al frontmatter de [[frontend]] (llista `us` amb TG-95 i TG-76). `tsc` i els tests relacionats passen; `UserActions.test.tsx` va superar el temps límit un cop dins l'execució completa i passa tot sol.

## Actualització 2026-12-08: criteri 9

Comprovat a la web amb una API falsa local: 360 i 1366 px, quatre temes (forçats temporalment), text doblat i desplegable obert. Contrast calculat des dels tokens (sense el blur): text 9,47:1 com a mínim, idioma seleccionat 5,80:1, anell de focus 4,18:1. S'ha trobat i corregit [[2026-12-08-tg-95-sortir-tapa-desplegable]]. El criteri 8, amb un lector de pantalla real, l'ha comprovat Raquel (08/12/2026).

## Pendent

- Comprovació visual a la web per part de Raquel: barra a 360 px i en portàtil, quatre temes, text al 200 % i desplegable obert.
- Tornar el focus al botó en tancar amb Escape (WCAG 2.4.3), si l'equip ho vol en una altra US.
- El `pnpm lint` global falla en local per CRLF a la còpia de treball de Windows (preexistent, aliè a la US).
- PR, review i fusió; tancar #834 i #835 i la US a Taiga.
