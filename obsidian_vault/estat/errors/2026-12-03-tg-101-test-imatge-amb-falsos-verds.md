---
titol: "TG-101: el test de la imatge de moderació podia passar en verd amb defectes"
tipus: error-testing
estat: corregit
data: "2026-12-03"
us: ["TG-101"]
font: "Review de la tasca 3/7 de TG-101 (#512); correcció a 8fef030c"
fase: review
capa: infra
regressio: "infra/scripts/test-moderation-image.sh"
commit: "8fef030c"
llico: cap
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: el test de la imatge de moderació podia passar en verd amb defectes

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La review va detectar que la primera versió del test (`888d4f69`) podia donar per bona una imatge o un `Dockerfile` defectuosos:

- una imatge sense les biblioteques de CPU de ggml, perquè `llama-server --version` passa sense elles i llavors no es pot carregar cap model;
- només s'exigien i es provaven dos dels quatre SHA-256 (no els de `config.json` ni `preprocessor_config.json`);
- no s'exigia una etapa de verificació, ni que `sha256sum --strict --check` fes servir els valors, ni que els pesos arribessin a `model` passant-hi;
- els `grep` sobre el `Dockerfile` es podien complir amb un comentari, o amb el text fora de la instrucció que tocava (revisió de llama.cpp, `GGML_NATIVE=OFF`);
- el control del digest només mirava les línies `FROM` amb `:` o `/` a la referència, no `COPY/ADD --from` ni `RUN --mount=from=`.

## Causa

El test comprovava la presència de text al `Dockerfile` i una ordre superficial del binari, no les propietats que volia garantir.

## Correcció

A `8fef030c`:

- s'exigeixen `libggml-cpu-haswell.so` i `libggml-cpu-x64.so`;
- les comprovacions es fan sobre línies lògiques (sense comentaris i amb les continuacions unides) i sobre la instrucció concreta;
- s'exigeixen les etapes `download`, `verify`, `runtime` i `model`; `download` només la pot fer servir `verify`, i `verify` només `model`, que n'ha de copiar els pesos;
- totes les referències externes a imatges han d'anar fixades per digest;
- els quatre SHA-256 han d'aparèixer a la comprovació i, amb `--full`, cadascun amb un valor erroni ha de trencar el build.

## Test de regressió

`infra/scripts/test-moderation-image.sh`. El mateix script és la comprovació: no hi ha cap test automàtic que li passi una imatge o un `Dockerfile` defectuosos.

## Lliçó

Cap canvi a skills ni convencions: primer cas anotat d'un test d'imatge, i la correcció queda dins l'script. Si la causa es repeteix, la lliçó passa a ser obligatòria ([[retroalimentacio-de-testing]]).

Convenció posterior: [[testing#Retroalimentació dels errors trobats (TG-657)]].

Component: [[moderation]].
