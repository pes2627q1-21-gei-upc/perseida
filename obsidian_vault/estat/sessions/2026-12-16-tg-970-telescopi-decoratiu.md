---
titol: "Sessió TG-970: TelescopeIcon decoratiu sense avís a la web"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-970"]
font: "Issue TG-970 de Taiga i pla aprovat a la sessió"
etiquetes: [sessio, frontend, bugfix, accessibilitat]
---

# Sessió 2026-12-16 · TelescopeIcon decoratiu (TG-970)

## Objectiu

Que obrir un esdeveniment a la web (Expo, dev) no mostri l'avís de React «Received `false` for a non-boolean attribute `accessible`».

## Canvi

`TelescopeIcon` passava `accessible={false}` al `<Svg>`; a la web `react-native-svg` el bolcava a l'`<svg>` del DOM. Ara l'`<Svg>` porta `aria-hidden` (web) i `importantForAccessibility="no-hide-descendants"` (Android). El botó pare (`EventActionBar`) continua portant el nom. No s'ha trobat cap altre `<Svg>` propi amb el mateix patró.

`aria-hidden` s'usa directament perquè react-native-web 0.21 ignora `accessibilityElementsHidden` i `importantForAccessibility` (vegeu [[frontend]], secció del xat); `createDOMProps` sí que emet `aria-hidden`.

## Verificació

- Test en vermell (`test:` 45b3abcc) abans del `fix:` (b07f936e): 2 de 3 casos en vermell pel motiu correcte.
- El cas «sense console.error» passa ja en vermell: l'avís és de react-dom i el renderer natiu de Jest no el dispara. Fa de guarda contra regressions, no de prova del símptoma.
- Review (`reviewer-arquitectura`): sense troballes CRÍTICA, ALTA ni MITJANA.

## Pendent

- Comprovar a mà amb `expo start --web` que l'avís ha desaparegut i que l'`<svg>` surt amb `aria-hidden="true"`.
- PR i CI.

## Fora de l'abast

Els `accessible={false}` sobre `View`/`Pressable` són vàlids i no es toquen.
