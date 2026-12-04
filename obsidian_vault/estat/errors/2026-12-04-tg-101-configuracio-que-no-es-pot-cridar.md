---
titol: "La configuració de moderació acceptava valors que no es podien cridar"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Review de TG-101 (#514), commits fc671f61, bd5cc70f i 2020384d; branca feature/TG-101-moderation-client"
fase: review
capa: backend
regressio: "backend/tests/unit/infrastructure/moderation/test_config.py"
commit: bd5cc70f
llico: convencio
etiquetes: [error-testing, moderacio]
---

# La configuració de moderació acceptava valors que no es podien cridar

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`ModerationSettings` acceptava ports i hosts invàlids i un temps d'espera infinit. Alguns d'aquests valors fallaven en cridar amb una excepció que no era del port. L'error de validació, a més, citava la URL rebutjada.

## Causa

La validació només mirava l'esquema i que hi hagués host, i el temps d'espera només que fos positiu.

## Correcció

La configuració es rebutja en carregar-se i el text de l'error ja no inclou el valor. Les llistes `errors()` i `json()` de pydantic encara l'inclouen: no s'han de registrar.

## Test de regressió

`backend/tests/unit/infrastructure/moderation/test_config.py` (commits `fc671f61` i `2020384d`).

## Lliçó

Afegida a [[testing]]: la configuració d'un client extern es prova amb els valors que el client no pot fer servir.
