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

`useVisit` canvia la `key` d'`OutingForm` cada cop que la pantalla guanya el focus. Test: «the outing forms on coming back» a `OutingFormScreens.test.tsx`.

## Lliçó

En aquest layout, cap pantalla amb estat local no es pot donar per nova en tornar-hi: cal reiniciar-lo en guanyar el focus i provar-ho.
