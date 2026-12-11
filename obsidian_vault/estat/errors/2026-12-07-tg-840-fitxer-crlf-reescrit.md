---
titol: "TG-840: reescriure un test CRLF amb Python el passava sencer a LF"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Escriptura dels tests de TG-840 (qa-tester, 07/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "git diff --stat i git ls-files --eol dels fitxers tocats"
commit: "d14d1a87"
llico: cap
etiquetes: [error-testing]
---

# En editar test_scheduler_lifecycle.py amb un script, el diff mostrava el fitxer sencer canviat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després d'afegir un test a `backend/tests/integration/test_scheduler_lifecycle.py`, el diff mostrava 508 línies canviades en lloc d'unes 24.

## Causa

El fitxer és CRLF a l'índex de `develop` (ja ho era abans d'aquesta US). Reescriure'l amb Python en mode text el va convertir a LF.

## Correcció

Es van restaurar els CRLF i el diff va quedar en 24 línies. Al commit, el fitxer continua CRLF, com a `develop` (`git ls-files --eol`: `i/crlf`).

## Test de regressió

No n'hi ha; es comprova amb `git ls-files --eol` abans del commit.

## Lliçó

Cap: ja hi ha una nota semblant de TG-66 ([[2026-12-04-tg-66-crlf-al-test-d-apodvideo]]). Abans de reescriure un fitxer amb un script, comprovar-ne els salts de línia amb `file` (afegit als encàrrecs dels subagents d'aquesta US).
