---
titol: "Un text amb un substitut solt fallava sense l'error del port"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "TG-101 (#514), commits 7bb1b127 i 14f97e6b; branca feature/TG-101-moderation-client"
fase: review
capa: backend
regressio: "backend/tests/integration/test_moderation_client.py"
commit: 14f97e6b
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un text amb un substitut solt fallava sense l'error del port

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El client de [[moderation]] no podia enviar un text amb un substitut Unicode solt i la fallada no era cap dels dos errors del port.

## Causa

Aquest text no es pot codificar en UTF-8 i, per tant, no pot viatjar com a JSON. El client no ho preveia.

## Correcció

Abans d'enviar, el client comprova la codificació i llança `MODERATION_REJECTED_INPUT`.

## Test de regressió

`backend/tests/integration/test_moderation_client.py` (commit `7bb1b127`).

## Lliçó

Cap canvi de convenció: el cas queda cobert pel test.
