---
titol: "TG-671: cinc fitxers comitats amb CRLF, i Stryker en mutava el fitxer sencer"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-671"]
font: "Sessió de TG-671 (02/12/2026)"
fase: prova-manual
capa: transversal
regressio: "comprovació amb `git diff --stat origin/develop...HEAD` i `git ls-files --eol`"
commit: "17d3ae3c"
llico: convencio
etiquetes: [error-testing]
---

# TG-671: cinc fitxers comitats amb CRLF, i Stryker en mutava el fitxer sencer

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`pnpm test:mutation` va instrumentar 472 mutants en 4 fitxers, amb un sol rang per fitxer. `git diff --stat origin/develop...HEAD` donava 2.172 línies afegides per un canvi d'unes 380, i `git ls-files --eol` donava `i/crlf` per als cinc fitxers editats.

## Causa

La working copy té els fitxers amb CRLF (`w/crlf`) i l'índex els té amb LF, amb `core.autocrlf=false`. Els fitxers que es van editar sense tornar-los a escriure sencers (amb `Edit` o `eslint --fix`) van conservar el CRLF i es van comitar així, de manera que el diff els marcava sencers. És la mateixa causa que [[2026-11-30-tg-73-crlf-a-quinze-fitxers]] i [[2026-12-02-tg-71-openapi-exportat-amb-crlf]]. ESLint també ho delatava (`Delete ␍` a tots els fitxers), però s'havia passat amb `endOfLine: auto`.

## Correcció

Abans de cap push es van tornar a fer els tres commits de la branca amb els mateixos missatges i els fitxers en LF (contingut idèntic si s'ignora el CR). Diff final: 380+/107−, 21 rangs i 81 mutants.

## Test de regressió

Cap automàtic. Es comprova amb `git diff --stat` contra la base i `git ls-files --eol` (ha de dir `i/lf`).

## Lliçó

És la tercera vegada que passa: la lliçó de [[2026-11-30-tg-73-crlf-a-quinze-fitxers]] passa a ser obligatòria. **Abans de cada commit, mira `git diff --cached --stat`**, i si ESLint es queixa de `␍`, converteix el fitxer a LF en lloc de silenciar la regla. Es proposa a l'equip una issue per afegir `* text=auto eol=lf` a `.gitattributes`, que ho evitaria de cop.
