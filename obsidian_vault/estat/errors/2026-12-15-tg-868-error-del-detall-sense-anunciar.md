---
titol: "TG-868: l'error del detall de la sortida no s'anunciava"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-868", "TG-923"]
font: "Review d'AlexGa03 a la PR #331"
fase: review
capa: frontend
regressio: "frontend/src/features/outings/components/OutingDetailScreen.membership.test.tsx::reads the failure out: a polite live region and out loud on iOS, every time"
commit:
llico: cap
etiquetes: [error-testing]
---

# L'error del calendari es veia però no es llegia en veu alta

## Símptoma

Si fallava el calendari (o apuntar-se, sortir o esborrar), el missatge sortia a la pantalla, però un lector de pantalla no l'anunciava.

## Causa

El text només tenia `accessibilityRole="alert"`, que no n'hi ha prou: Android necessita una *live region* i iOS un anunci explícit. El test buscava l'alerta pel rol i no comprovava l'anunci.

## Correcció

`accessibilityLiveRegion="polite"` i `useAnnounceOnIos`, com ja feia l'avís d'apuntar-se.

## Test de regressió

`reads the failure out: a polite live region and out loud on iOS, every time`; comprova també que un segon error igual es torna a anunciar.

## Lliçó

La regla ja és al checklist d'accessibilitat de la skill `frontend-component`; no s'hi va contrastar el text d'error en reutilitzar-lo per al calendari. No cal ampliar-la.
