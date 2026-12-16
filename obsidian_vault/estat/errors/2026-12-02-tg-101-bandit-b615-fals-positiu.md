---
titol: "TG-101: bandit B615 en vermell per una càrrega de model local"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-101"]
font: "Tasca 2/7 de TG-101 (#511); infra/moderation/pyproject.toml"
fase: roig-inesperat
capa: backend
regressio: "uv run bandit -c pyproject.toml -r app -ll --ignore-nosec"
commit: "e8cc571d"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: bandit B615 en vermell per una càrrega de model local

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`bandit` en vermell amb B615 a la càrrega del model d'imatge.

## Causa

Fals positiu: B615 demana fixar una revisió del Hub, però el model només es carrega d'un directori local amb `local_files_only=True` i no es descarrega res.

## Correcció

`skips = ["B615"]` a `[tool.bandit]`, amb el motiu al comentari. L'omissió val per a tot `app/`.

## Test de regressió

Ho comprova `bandit` al job `moderation`. Que la càrrega sigui local ho cobreix `infra/moderation/tests/test_providers.py::test_tg101_image_provider_loads_local_files_with_one_thread`.

## Lliçó

Cap: fals positiu aïllat. Si el servei arribés a carregar res del Hub, cal retirar l'omissió.

Component: [[moderation]].
