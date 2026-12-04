---
titol: "TG-101: escriure avisos podia bloquejar l'aturada i perdre l'informe"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Reviews de la tasca 4/7 (#513); commits fc416e4c, 1339705f, 3f4fdccf, 9c4938f2, 259ecd7a i c09efa90"
fase: review
capa: infra
regressio: "infra/scripts/test_measure_moderation.py::BlockedTerminalTest, ::SlowReportReaderTest i ::WriterThreadFailureTest"
commit: "9c4938f2"
llico: convencio
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: escriure avisos podia bloquejar l'aturada i perdre l'informe

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

- Amb la sortida d'errors sense llegir, l'avís previ al `kill` no tornava i el contenidor no s'aturava.
- El mateix bloqueig podia impedir la neteja.
- L'informe es podia perdre si es llegia tard, i la fallada d'un fil d'escriptura podia afectar la neteja.

## Causa

L'escriptura de missatges, que pot bloquejar o fallar, era al camí de l'aturada i la neteja.

## Correcció

- `1339705f`: primer es mata i després s'avisa.
- `9c4938f2`: avisos i informe s'escriuen en segon pla.
- `c09efa90`: s'espera l'informe amb un màxim de 30 s i es neteja encara que falli un fil.

Límit conegut: si l'informe no es llegeix a temps, es pot perdre o quedar tallat.

## Test de regressió

- `infra/scripts/test_measure_moderation.py::BlockedTerminalTest` (vermells a `fc416e4c` i `3f4fdccf`).
- `::SlowReportReaderTest` i `::WriterThreadFailureTest` (vermells a `259ecd7a`).

## Lliçó

Causa repetida: una acció de seguretat en sèrie darrere d'una operació que es pot bloquejar, com a [[2026-12-04-tg-101-vigilancia-encallada-amb-docker]]. Recollida com a convenció a [[testing#Retroalimentació dels errors trobats (TG-657)]]: les guardes i la neteja no depenen d'E/S ni d'ordres externes que es puguin bloquejar, i cadascuna es prova amb aquesta operació bloquejada.

Component: [[moderation]].
