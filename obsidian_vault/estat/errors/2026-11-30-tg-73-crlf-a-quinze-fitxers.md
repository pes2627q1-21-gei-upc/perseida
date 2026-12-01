---
titol: "TG-73: fitxers convertits a CRLF per les eines (soroll de diff)"
tipus: error-testing
estat: corregit
data: "2026-11-30"
us: ["TG-73"]
font: "Sessió de TG-73 (30/11/2026)"
fase: review
capa: transversal
regressio: "comprovació amb `git diff --check`"
commit: "99243a0a"
llico: convencio
etiquetes: [error-testing]
---

# TG-73: fitxers convertits a CRLF per les eines (soroll de diff)

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Quinze fitxers del diff de TG-73 apareixien modificats sencers: tots els salts de línia havien passat de LF a CRLF. El diff de fitxer sencer amaga els canvis reals i fa impossible revisar la PR.

## Causa

Unes eines d'edició d'aquest entorn (Windows) van escriure CRLF en fitxers que al repositori són LF. Ningú no va mirar `git diff --stat` abans de comitar.

## Correcció

Commit «normalitza a LF els fitxers convertits a CRLF» (`99243a0a`): els quinze fitxers tornen a LF i el diff queda reduït als canvis reals.

## Test de regressió

No es pot automatitzar com a test de producció. Es comprova a mà amb `git diff --check` i `git diff --stat` (un nombre de línies tocades gairebé igual al del fitxer sencer delata el problema).

## Lliçó

Abans de cada commit, mira `git diff --stat` (un fitxer amb tantes línies tocades com té delata un canvi de salts de línia) i executa `git diff --check`. Cal fer-ho sobretot amb fitxers escrits per eines o subagents a Windows.
