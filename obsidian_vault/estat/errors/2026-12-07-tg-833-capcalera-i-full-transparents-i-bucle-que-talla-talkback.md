---
titol: "TG-833 · Capçalera i full d'esdeveniment transparents, i un bucle d'animació que fa perdre el focus a TalkBack"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-833", "TG-55"]
font: "Prova manual al Pixel 10 Pro (Android 17) amb TalkBack"
fase: prova-manual
capa: frontend
regressio: "frontend/src/shared/ui/GlassPanel.test.tsx, TopBar.test.tsx, EventSheet.test.tsx i useScreenReaderEnabled.test.ts"
commit: "62f989e7 (test), f72472cc (fix), f3d4bc3c (test), 08eab666 (fix)"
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

- `GlassPanel` accepta `solid` (vidre opac `glassSolid`, sense blur); `TopBar` i `EventSheet` l'usen.
- Nou hook `useScreenReaderEnabled`; `Lake` atura el bucle si hi ha lector de pantalla actiu.

## Test de regressió

Els tests de superfície opaca i els cinc del hook. Es van veure fallar abans de cada correcció. La verificació visual al dispositiu confirma que ja no es transparenta.

## Lliçó

Cap canvi de skill ni de convenció. Pendent (no corregit aquí): TalkBack se salta el títol «Fitxa tècnica» i, en tocar una targeta, el focus salta a «Dades tècniques»; es deixen com a seguiment.
