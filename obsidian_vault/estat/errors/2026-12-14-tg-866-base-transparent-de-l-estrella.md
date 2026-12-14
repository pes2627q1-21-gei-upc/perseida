---
titol: "TG-866: el test de EventRow va perdre el fons transparent base de l'estrella"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Suite completa de Jest amb cobertura a Docker (2026-12-14)"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/features/events/components/EventRow.test.tsx::centres the star on a transparent background until it is pressed; frontend/src/features/events/components/SubscriptionStar.test.tsx::keeps static touch geometry on Pressable and paints its surface inside"
commit: "e36b5f12, f2001c86"
llico: skill
etiquetes: [error-testing, frontend, esdeveniments, nativewind]
---

# TG-866: el test de EventRow va perdre el fons transparent base de l'estrella

## Símptoma

La suite completa va fallar a `EventRow.test.tsx`: l'estil del botó ja no declarava `backgroundColor: 'transparent'`.

## Causa

En moure el fons dinàmic de `SubscriptionStar` a una `View` interior, també es va retirar del `Pressable` el fons transparent estàtic. El test existent i els usos de l'estrella a la fila depenien d'aquesta base estable.

## Correcció

S'ha conservat `backgroundColor: 'transparent'` a l'estil objecte del `Pressable`; el feedback premut continua a la superfície interior.

## Test de regressió

`EventRow.test.tsx` comprova el fons transparent base. `SubscriptionStar.test.tsx` comprova que la geometria i el fons base són estàtics i que la superfície interior conserva el feedback premut.

## Lliçó

En moure estats visuals a una superfície interior per NativeWind, preserva a `Pressable` la geometria i el fons base estàtics que els consumidors observen. Valida també una fila representativa. Vegeu `.agents/skills/frontend-component/SKILL.md`.
