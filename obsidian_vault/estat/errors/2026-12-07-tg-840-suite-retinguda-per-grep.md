---
titol: "TG-840: la suite completa semblava penjada perquè la sortida passava per grep"
tipus: error-testing
estat: corregit
data: "2026-12-08"
us: ["TG-68"]
font: "Validació del vermell de TG-840 (qa-tester, 07/12/2026)"
fase: roig-inesperat
capa: backend
regressio: "no aplica (és de procés)"
commit: "d14d1a87"
llico: cap
etiquetes: [error-testing]
---

# La suite completa semblava penjada perquè grep en retenia la sortida

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de més de 13 min, l'execució de tota la suite no mostrava res i semblava penjada.

## Causa

La sortida de `pytest` passava per `grep`, que no escriu res fins que té línies que coincideixen, i amb l'ordre aleatori la integració és lenta.

## Correcció

S'executa la suite amb la sortida a un fitxer de log i se'n llegeix el final (va acabar bé en 9 min 34 s).

## Test de regressió

No n'hi ha: no és un error del codi ni dels tests.

## Lliçó

Cap a cap skill: als encàrrecs dels subagents d'aquesta US s'hi va afegir «la suite completa va a un fitxer de log».
