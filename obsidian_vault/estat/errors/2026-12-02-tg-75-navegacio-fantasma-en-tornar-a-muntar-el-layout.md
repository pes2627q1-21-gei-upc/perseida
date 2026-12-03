---
titol: "TG-75: tornar a muntar el layout repetia la navegació a un avís ja tractat"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/notifications/hooks/useReminderNavigation.test.tsx"
commit: "85a326f9"
llico: cap
etiquetes: [error-testing]
---

# TG-75: tornar a muntar el layout repetia la navegació a un avís ja tractat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de tancar la sessió i tornar a entrar, `getLastNotificationResponseAsync` tornava a retornar l'últim avís tocat i l'app navegava a un esdeveniment que ja s'havia obert.

## Causa

La resposta de l'avís es llegia de `expo-notifications` però no s'oblidava un cop tractada; en tornar a muntar el hook, la mateixa resposta es tornava a gestionar.

## Correcció

Després de tractar una resposta es crida `clearLastNotificationResponse()` (`85a326f9`, amb el `test:` `79160c1a` abans). No s'esborra la d'una notificació que no és un recordatori.

## Test de regressió

`useReminderNavigation.test.tsx`: «forgets the response once handled, so a remount (logout, login) never replays it», «forgets the response also when the tap arrives through the listener» i «does not clear the response of a notification that is not a reminder».

## Lliçó

Cap de nova: una font d'estat externa que sobreviu al component (l'última resposta d'`expo-notifications`) s'ha d'esborrar explícitament en consumir-la, i la prova ha de remuntar el hook.
