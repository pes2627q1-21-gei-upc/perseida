---
titol: "El formulari de nova sortida conservava les dades de l'anterior"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-868"]
font: "Prova manual al web (14/12/2026)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/outings/components/OutingFormScreens.test.tsx::the outing forms on coming back"
llico: cap
etiquetes: [error-testing]
---

# El formulari de nova sortida conservava les dades de l'anterior

## Símptoma

Després de crear una sortida, «Crea una sortida» obria el formulari omplert amb les dades de l'última.

## Causa

Les rutes ocultes del layout de pestanyes continuen muntades en sortir-ne, i `useForm` només llegeix `defaultValues` en muntar. La pantalla d'editar tenia el mateix defecte.

## Correcció i test

Qui obre el formulari hi passa `openedAt`, que fa de `key` d'`OutingForm`: només comença de nou quan s'obre. Tests: «the outing forms of a screen kept mounted» a `OutingFormScreens.test.tsx`.

La primera correcció remuntava el formulari cada cop que la pantalla guanyava el focus. La review de la PR va detectar que així es perdia el que s'havia escrit en tornar d'una altra pantalla (l'avís de pendents o un recordatori).

## Lliçó

En aquest layout, cap pantalla amb estat local no es pot donar per nova en tornar-hi. Guanyar el focus no vol dir obrir de nou: el reinici l'ha de demanar qui obre la pantalla.
