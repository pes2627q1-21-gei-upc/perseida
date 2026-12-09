---
titol: "La base de la primera PR de l'stack de TG-81 va quedar a main"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#709); PR #255, #263 i #266; timeline de #255 (base_ref_changed, 07/12/2026 15:16 i 17:09 UTC); gh stack link --help (v0.3.0)"
fase: prova-manual
capa: infra
regressio: "No automatitzat: és una ordre de gh stack; es comprova amb gh pr view <n> --json baseRefName després de cada link"
commit: "40b2947c"
llico: convencio
etiquetes: [error-testing, git, pull-requests, gh-stack]
---

# La base de la primera PR de l'stack de TG-81 va quedar a main

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En afegir la 3/8 (#266) a l'stack de TG-81, la PR de baix (#255, 1/8) apuntava a `main` en lloc de `develop`. Segons el timeline de #255, la base havia canviat el 07/12/2026 a les 15:16 UTC, abans de la sessió de la 3/8. Per sortir-ne:

- `gh stack link --base develop ...` va fallar amb un 422.
- `gh pr edit 255 --base develop` va fallar perquè la PR era dins d'un stack.

## Causa

Probablement, un `gh stack link` sense `--base`: segons `gh stack link --help` (v0.3.0), la base de la PR de baix és per defecte la branca per defecte del repositori, que aquí és `main`. No s'ha pogut reproduir quina ordre exacta la va canviar. A més, GitHub no deixa canviar la base d'una PR mentre és dins d'un stack.

## Correcció

La persona va desfer l'stack i el va tornar a crear:

```bash
gh stack unstack 265
gh pr edit 255 --base develop
gh stack link --base develop 255 263 266
```

L'stack nou és el #267 (3 PR, base `develop`). Bases comprovades amb `gh pr view`: #255 → `develop`, #263 → `feature/TG-81-moderation-domain`, #266 → `feature/TG-81-moderation-persistence`; les tres en esborrany.

## Test de regressió

No es pot automatitzar: és una ordre de `gh stack`. Després de cada `gh stack link`, comprova la base de la PR de baix amb `gh pr view <n> --json baseRefName`.

## Lliçó

Convenció, a la guia [[pr-apilades-amb-gh-stack]]: posa sempre `--base develop` a `gh stack init` i `gh stack link`. Per canviar la base d'una PR que és dins d'un stack, primer `gh stack unstack <número>`, després `gh pr edit --base` i, al final, `gh stack link --base develop ...`.
