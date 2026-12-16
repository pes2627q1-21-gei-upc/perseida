---
titol: "Sessió 2026-12-16 · TG-967 tema Posta i Vermell"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-967"]
font: "Issue #967 de Taiga; commits de la branca feature/TG-967-tema-posta-vermell"
etiquetes: [sessio, frontend]
---

# Sessió 2026-12-16 · TG-967 tema Posta i Vermell

## Objectiu

Poder triar «Posta» i «Vermell» al selector de tema del perfil, ara amb un desplegable de 5 opcions, i alinear el botó «Les meves sortides» amb el de «Notificacions».

## Què s'ha fet

- `ThemeMode` passa a `system | light | posta | dark | vermell`; `useTheme` retorna `dia`, `posta`, `nit` o `vermell`. La persistència ja servia: només calia que `isThemeMode` els accepti.
- `ThemeModeCard` és ara un acordió (opció C d'un mockup comparat amb la persona): fila «Tema» amb el tema actual i llista de 5 opcions amb mostra de cel.
- «Les meves sortides» és una targeta igual que «Notificacions» (`ProfileLinkCard`) i va just damunt de «Les teves insígnies».
- Textos ca/es/en. Sense dependències noves.
- TDD: test en vermell (`test:`) abans dels `feat:`. Un test web que feia servir `vermell` com a valor invàlid es va corregir després (`test:` posterior).

## Decisions preses

Cap ADR. La persona va triar l'acordió (en lloc de pastilla, fila amb llista flotant o full inferior). El radiogroup no és `accessible` per no agrupar els radios a VoiceOver.

## Canvis al vault

`arquitectura/frontend.md`: secció «Selector de tema».

## Pendent / següents passos

- [ ] Provar l'acordió amb VoiceOver (iOS) i al web amb teclat.
- [ ] Comprovar el contrast als quatre temes en dispositiu.
- [ ] PR cap a `develop`, review d'una altra persona i fusió.

## US de Taiga

- TG-967
