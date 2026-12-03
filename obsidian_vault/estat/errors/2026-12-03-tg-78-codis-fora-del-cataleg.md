---
titol: "TG-78: set codis d'error nous no eren al catàleg"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-78"]
font: "Review de la PR #217 (03/12/2026)"
fase: review
capa: backend
regressio: "No automatitzable: el catàleg és documentació de la skill gestio-errors; es comprova a la review amb el checklist «Codi registrat al catàleg»"
commit: "pendent (commit `docs(errors)` de la persona responsable)"
llico: cap
etiquetes: [error-testing, errors]
---

# TG-78: set codis d'error nous no eren al catàleg

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`CANNOT_SUSPEND_SELF`, `CANNOT_SUSPEND_ADMIN`, `ACCOUNT_ALREADY_SUSPENDED`, `ACCOUNT_NOT_SUSPENDABLE`, `INVALID_USER_CURSOR`, `SUSPENSION_REASON_EMPTY` i `SUSPENSION_REASON_TOO_LONG` s'usaven al backend però no eren a `.agents/skills/gestio-errors/references/cataleg-codis.md`.

## Causa

Es va saltar el pas 2 de la skill `gestio-errors` (registrar el codi amb els textos aprovats) en crear els errors del domini i del servei.

## Correcció

Secció «Codis de la gestió d'usuaris (TG-78)» al catàleg, amb status, classe i textos ca/es/en aprovats per la persona responsable. Còpia de `.claude/skills/` sincronitzada amb `sync-skills`.

## Test de regressió

No es pot automatitzar: el catàleg és documentació, no codi. Es comprova a la review amb el checklist de la skill `gestio-errors` («Codi registrat al catàleg»).

## Lliçó

Cap: la skill ja ho demana i té el checklist; va ser una omissió puntual. Les claus i18n del frontend arriben amb la PR 2 de TG-78.
