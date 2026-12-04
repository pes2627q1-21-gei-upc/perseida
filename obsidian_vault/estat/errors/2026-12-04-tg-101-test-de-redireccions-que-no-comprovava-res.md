---
titol: "Els tests de redirecció passaven encara que es tragués la protecció"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Review de TG-101 (#514), commit 0f88c27c; branca feature/TG-101-moderation-client"
fase: review
capa: backend
regressio: "backend/tests/integration/test_moderation_client.py"
commit: 0f88c27c
llico: convencio
etiquetes: [error-testing, moderacio]
---

# Els tests de redirecció passaven encara que es tragués la protecció

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Els tests de redirecció de text i d'imatge passaven sense `follow_redirects=False` a la petició.

## Causa

El client `httpx` injectat pel test no seguia redireccions, de manera que es comprovava el client i no el codi.

## Correcció

Els tests injecten un client que sí que les segueix. Sense la línia, 7 casos fallen.

## Test de regressió

`test_moderation_client.py::test_tg101_a_redirect_is_not_followed` i `test_moderation_client_image.py::test_tg101_an_image_redirect_is_not_followed`.

## Lliçó

Afegida a [[testing]].
