---
titol: "TG-101: mypy en vermell perquè el TestClient va passar a usar httpx2"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-101"]
font: "Tasca 2/7 de TG-101 (#511); infra/moderation/pyproject.toml"
fase: roig-inesperat
capa: backend
regressio: "uv run mypy . (job moderation de la CI)"
commit: "e8cc571d"
llico: cap
etiquetes: [error-testing, moderacio]
---

# TG-101: mypy en vermell perquè el TestClient va passar a usar httpx2

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`mypy` en vermell a `infra/moderation/` en afegir les dependències de la inferència.

## Causa

`transformers` porta `httpx2`, i el `TestClient` de Starlette l'usa quan hi és; els tests anoten `httpx.Response`.

## Correcció

Override de `mypy` a `pyproject.toml`: `follow_imports = "skip"` per a `httpx2` i `httpx2.*`.

## Test de regressió

No hi ha un test de pytest: ho comprova `uv run mypy .`.

## Lliçó

Cap: cas aïllat d'una dependència transitiva; queda explicat al comentari de `pyproject.toml`.

Component: [[moderation]].
