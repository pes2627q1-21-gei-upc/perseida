---
titol: "Un test de l'historial directe esperava que l'altra persona veiés un missatge pendent"
tipus: error-testing
estat: corregit
data: "2026-12-07"
us: ["TG-81"]
font: "TG-81 (#711); branca feature/TG-81-moderation-broadcast, vermell del cicle C"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/integration/direct_chat/test_direct_api_rest.py (test_tg81_t5_*)"
commit: "8b7d828b"
llico: cap
etiquetes: [error-testing, moderacio]
---

# Un test de l'historial directe esperava que l'altra persona veiés un missatge pendent

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En validar el vermell amb el verd mínim, un test nou de l'historial directe fallava.

## Causa

L'expectativa del test era errònia: la Bob només veu els missatges aprovats i els seus, no el pendent de l'Ana.

## Correcció

S'ha corregit l'expectativa al test unitari i al REST abans del commit.

## Test de regressió

Els tests `test_tg81_t5_*` de l'historial directe.

## Lliçó

Cap: el verd mínim va servir per detectar-ho abans del commit.
