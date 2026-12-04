---
titol: "TG-101: el test del Compose de moderació passava en verd amb defectes"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Primera review del test del Compose (tasca 4/7, #513); commits edae8886 i 65d2b4bd"
fase: review
capa: infra
regressio: "infra/scripts/test_moderation_compose.py"
commit: "65d2b4bd"
llico: convencio
etiquetes: [error-testing, moderacio, docker]
---

# TG-101: el test del Compose de moderació passava en verd amb defectes

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La primera versió del test (`edae8886`) no hauria detectat:

- a local, una imatge diferent de la prevista o descarregable (imatge i `pull_policy` només es comprovaven a producció);
- `command`, `entrypoint`, `volumes` o `environment` que sobreescrivissin la imatge, ni un canvi de `restart`;
- que `api` deixés de compartir la xarxa `internal`;
- canvis d'`interval`, `timeout` o `retries` del healthcheck;
- arguments de build a l'override.

A més, un canvi només al `Dockerfile` no activava el job que l'executa.

## Causa

El test comprovava uns quants valors i l'absència del stub anterior, no totes les propietats que el servei havia de complir, ni tots els fitxers de què depenen.

## Correcció

A `65d2b4bd` s'exigeixen aquestes propietats als dos Compose resolts, s'admeten opcions a les línies `FROM` i `infra/moderation/Dockerfile` entra al filtre de la CI.

## Test de regressió

`infra/scripts/test_moderation_compose.py`. El filtre de la CI no té test automàtic: es revisa a mà.

## Lliçó

Causa repetida: és la mateixa que [[2026-12-03-tg-101-test-imatge-amb-falsos-verds]]. Recollida com a convenció a [[testing#Retroalimentació dels errors trobats (TG-657)]]: un test d'infraestructura o configuració comprova les propietats que ha de garantir, de manera que cada defecte possible el faci fallar.

Component: [[moderation]].
