---
titol: "TG-101: una opció de llama-server aprovada sense mesurar anul·lava la reutilització del prefix"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-101"]
font: "Tasca 2/7 de TG-101 (#511); commits fd1ca60c i ec4a62bd; mesura local"
fase: prova-manual
capa: backend
regressio: "infra/moderation/tests/test_llama_server.py::test_tg101_default_command_and_startup_deadline"
commit: "ec4a62bd"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: una opció de llama-server aprovada sense mesurar anul·lava la reutilització del prefix

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Mesura local amb 5 textos:

| Configuració | Mediana | Tokens en memòria cau |
|---|---|---|
| amb `--ctx-checkpoints 0` | 31,4 s | 0 |
| sense l'opció | uns 7,7 s | 481 |

> [!warning] Latències no representatives
> El portàtil era en mode `power-saver`. Serveixen per comparar, no com a latència del servei.

## Causa

`--ctx-checkpoints 0` es va aprovar sense mesurar-ne l'efecte; anul·lava la reutilització del prefix entre peticions.

## Correcció

S'ha tret l'opció; es manté `--cache-ram 0`.

## Test de regressió

`infra/moderation/tests/test_llama_server.py::test_tg101_default_command_and_startup_deadline` comprova que l'opció no hi és. La reutilització del prefix i la latència no tenen test automàtic: es comproven a mà amb el model real.

## Lliçó

Cap canvi a skills ni convencions de moment: cas aïllat. Les opcions de rendiment o memòria s'han de mesurar abans d'aprovar-les.

Component: [[moderation]].
