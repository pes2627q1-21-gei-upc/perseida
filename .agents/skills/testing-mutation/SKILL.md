---
name: testing-mutation
description: Mutation testing de Perseida - mutmut al domini del backend i Stryker al frontend, només sobre els fitxers canviats de la PR (al frontend, només les seves línies canviades), interpretació dels mutants supervivents i llindar de score >= 70 %. Usa-la quan modifiquis lògica de domini i vulguis comprovar que els tests detecten errors de debò, o quan hagis d'interpretar un informe de mutants.
---

# Testing: mutation testing

La cobertura diu quines línies s'executen, no si els tests detecten errors. El mutation testing canvia el codi (`>` per `>=`, `+` per `-`, treu una condició) i comprova que algun test falla; un mutant que sobreviu és un forat als tests.

Segueix el protocol `vault-context` (AGENTS.md) i les ADR vigents. Convenció: `obsidian_vault/convencions/testing.md`.

> [!info] Eines instal·lades i integrades (TG-359)
> `mutmut` (backend) i Stryker (frontend) estan instal·lats amb versions fixades i integrats a la CI de GitHub Actions. S'executen automàticament sobre els fitxers canviats a la PR (`backend/scripts/run_mutmut_diff.py` i `frontend/scripts/run-stryker-diff.mjs` / `pnpm test:mutation`) amb llindar bloquejant de score ≥ 70 %. Al frontend, dins de cada fitxer només es muten les línies afegides o canviades (rangs `fitxer:inici-final` de Stryker): els mutants del codi anterior d'un fitxer tocat no compten (esmena d'ADR-0028, TG-628).

## Quan usar-la / quan NO

- Usa-la: tota PR que canviï lògica de **domini** (backend `app/domain/`; la lògica de presentació crítica del frontend si la persona ho demana). Després de la fase verda del TDD, com a revisió dels tests.
- NO: infraestructura, adaptadors, routers, components visuals (soroll i temps de CPU sense valor), ni fitxers que no ha canviat la PR.
- No substitueix el TDD: el mutation testing audita els tests, no els escriu.

## Protocol de dubtes (OBLIGATORI)

No inventis res. Si falta qualsevol dada o hi ha més d'una opció raonable, ATURA'T abans d'escriure codi i pregunta a l'humà (si ets un subagent que no pot preguntar: retorna a l'agent principal un bloc `PREGUNTES PER A L'HUMÀ` amb les preguntes numerades i les opcions). Mai assumeixis un valor per defecte en silenci.

Preguntes d'aquesta skill:

1. Un mutant supervivent és equivalent (no canvia el comportament observable) o és un forat? Si no n'estàs segur, pregunta.
2. Es pot excloure un fitxer o una línia (`# pragma: no mutate`)? Justifica'ls amb la persona.

## Flux

1. Acaba el cicle TDD (`testing-tdd`) amb tot en verd.
2. Obtén els fitxers de domini canviats a la PR (`git diff --name-only origin/develop...HEAD -- backend/app/domain`).
3. Executa mutmut **només sobre aquests fitxers** amb l'script de diff (`uv run python scripts/run_mutmut_diff.py --base-branch <branca>`) i guarda l'informe (`mutmut results`). A Windows cal fer servir Docker: `docker run --rm -v "$(pwd)/..:/workspace" -w /workspace/backend -e UV_PROJECT_ENVIRONMENT=/tmp/venv python:3.14.9-slim sh -c "apt-get update -qq && apt-get install -y -qq git && pip install -q uv && git config --global --add safe.directory '*' && uv run python scripts/run_mutmut_diff.py"` (des de `backend/`).
4. Calcula el score: `(killed + timeout) / (killed + timeout + survived + no_tests + suspicious)`, on els mutants sense tests associats (`no_tests`) computen com a supervivents. **Llindar: >= 70 %.** Si hi ha mutants generats però no se'n prova cap, el pas falla.
5. Per a cada superviu: llegeix el mutant (`mutmut show <id>`), decideix si és equivalent o forat.
6. Forat: escriu un test que el mati (**primer en vermell** contra el mutant, commit `test:`), no canviïs el codi de producció per matar-lo.
7. Repeteix fins al llindar. Documenta a la PR el score i els equivalents.

Frontend: Stryker (`@stryker-mutator/core` amb el runner `@stryker-mutator/jest-runner`) configurat a `frontend/stryker.config.json` sobre els fitxers de lògica canviats (`pnpm test:mutation` que executa `node scripts/run-stryker-diff.mjs`), mateix llindar (score >= 70 %).

## Frontend en PR apilades

- El diff de Stryker s'ha de calcular contra la base real de la PR (la branca anterior de la pila), no contra `develop`: una comparació contra `develop` mesura codi que no és d'aquesta PR i el score no és comparable. Abans de donar per bo un score, confirma la base.
- Si la PR afegeix lògica condicional (no només atributs com `testID`), escriu-ne els tests abans i mesura en local els mutants d'aquestes línies abans de pujar-la: `pnpm exec stryker run --mutate "src/a.ts,src/b.tsx"`. Amb `--mutate` repetit només s'aplica l'últim: passa la llista separada per comes (TG-361; `obsidian_vault/estat/errors/2026-12-06-tg-361-stryker-frontend-sota-el-llindar-per-codi-e2e-sense-tests.md`).
- Els casos límit d'una lògica de lectura/estat (llista buida, missatge en directe) s'assegren amb l'ID exacte enviat o amb l'absència de la petició, no només que "es cridi".

## Interpretar supervivents

| Patró del mutant | Probable causa | Acció |
|---|---|---|
| `>=` -> `>` (o a l'inrevés) | Falta test del valor límit | Test amb límit, límit - 1 i límit + 1 |
| Condició eliminada o `and` -> `or` | Cap test exerceix l'altra branca | Test per branca |
| Constant canviada (0 -> 1, `""`) | El test no comprova el valor | Assertion sobre el valor exacte |
| `raise` eliminat / `code` canviat | No es comprova el `code` de l'error | `pytest.raises` + assert sobre `code` |
| Retorn canviat per `None` | Test sense assert sobre el retorn | Assert del resultat |
| Només canvia un missatge de log o una docstring | Equivalent | Excloure amb justificació |
| Optimització que no canvia el resultat | Equivalent | Excloure amb justificació |

## Checklist final

- [ ] Preguntes resoltes amb l'humà (equivalents, exclusions).
- [ ] Executat només sobre els fitxers de domini canviats.
- [ ] Score >= 70 %.
- [ ] Cada superviu és un test nou o un equivalent justificat per escrit.
- [ ] Cap test afeblit i cap codi de producció tocat per matar un mutant.
- [ ] Resultats reals reportats (no estimats).

## Què NO fer

- Perseguir 100 %: els mutants equivalents existeixen.
- Executar-lo sobre tot el repo a cada PR (és lent; per això només el diff).
- Excloure fitxers o línies sense justificació.
- Inventar xifres de score si no l'has executat.
- Fer push, merge o PR sense confirmació de la persona.
