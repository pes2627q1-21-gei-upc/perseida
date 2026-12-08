---
titol: "TG-833 · Capçalera i full d'esdeveniment transparents, i un bucle d'animació que fa perdre el focus a TalkBack"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-833", "TG-55"]
font: "Prova manual al Pixel 10 Pro (Android 17) amb TalkBack"
fase: prova-manual
capa: frontend
regressio: "frontend/src/shared/ui/GlassPanel.test.tsx, TopBar.test.tsx, EventSheet.test.tsx, useScreenReaderEnabled.test.ts, Lake.test.tsx, PerseidShower.calm.test.tsx, EventMap.test.tsx, useCalmMotion.test.ts i MessageBubble.motion.test.tsx"
commit: "47e7226b (test), a5545858 (fix), f47182fc (test), 2db88773 (feat), 5147d61c (test), 08deacdb (test), 555433d8 (fix), bbdd678a (test), d00fdf8a (fix), aacbee5f (test, mutants), 20b00f5a (test), 02dda7e9 (test), c2110c6e (fix)"
llico: cap
etiquetes: [error-testing, accessibilitat, android, talkback]
---

# Capçalera i full transparents, i bucle que talla TalkBack

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

1. A Android, el text de sota es transparentava a través de la capçalera i del full de l'esdeveniment: el vidre és translúcid i `BlurView` no desenfoca a Android.
2. Amb TalkBack, el foco es perdia i només s'arribava a les targetes arrossegant molt a poc a poc. El llac (`Lake`) anima en bucle sense parar (`withRepeat`).

## Causa

1. Android no té cap API de «reduir transparència» (`useReduceTransparency` torna sempre `false`) i el vidre del tema té alfa 0,62.
2. Un bucle d'animació infinit manté l'arbre d'accessibilitat en moviment (WCAG 2.2.2); només es parava amb «reduir moviment».

## Correcció

- `GlassPanel` accepta `solid`: a **Android** pinta el vidre opac `glassSolid`; a iOS i al web es manté el vidre amb blur. `TopBar` i `EventSheet` l'usen.
- Nou hook `useScreenReaderEnabled` i `useCalmMotion` (reduce motion o lector). `Lake`, `PerseidShower` i el punt d'enviament del xat (`MessageBubble`) aturen el bucle amb lector actiu; `MessageBubble` i `PerseidShower` fan `cancelAnimation` si el lector s'activa després del primer render, i l'halo `pm-pulse` del mapa (`EventMap`, nativa i web) també passa per `useCalmMotion`.
- Al web el hook torna sempre `false`: react-native-web respon `true` a `isScreenReaderEnabled()` i les escenes quedarien quietes per a tothom; allà només compta `prefers-reduced-motion`.

## Test de regressió

Els tests de superfície opaca, els del hook (inclòs `Platform.OS = 'web'`) i els de cada escena (el llac, `PerseidShower`, el punt d'enviament i l'halo del mapa, amb el lector actiu des del principi i activat després), inclosa la transició del lector de `false` a `true` al punt d'enviament. Es van veure fallar abans de cada correcció, tret del llac: el `feat:` del llac (2db88773) va abans del seu test (5147d61c), excepció acceptada i documentada a la PR i a la sessió. La verificació visual al dispositiu confirma que ja no es transparenta.

## Lliçó

Cap canvi de skill ni de convenció. Pendent (no corregit aquí): TalkBack se salta el títol «Fitxa tècnica» i, en tocar una targeta, el focus salta a «Dades tècniques»; es deixen com a seguiment.
