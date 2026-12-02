---
titol: "TG-55: el primer test en vermell del quart creixent fixava una banda d'il·luminació massa estreta"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-55"]
font: "Sessió de TG-55 (02/12/2026), càlcul lunar amb Skyfield (backend, PR2)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/infrastructure/events/test_skyfield_lunar.py::test_a_week_after_the_new_moon_it_is_a_half_moon"
commit: "205ed45a"
llico: cap
etiquetes: [error-testing]
---

# TG-55: el primer test en vermell del quart creixent fixava una banda d'il·luminació massa estreta

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El test «una setmana després de la lluna nova és mitja lluna» afirmava una il·luminació entre el 45 % i el 55 % a 7,4 dies de la lluna nova, i el primer test en vermell no es va poder tancar amb el càlcul de Skyfield sense eixamplar-ne la banda (el commit `205ed45a` la porta a 35–65 %).

## Causa

L'expectativa era massa estreta per a la física: el quart creixent no cau a un nombre fix de dies de la lluna nova, sinó entre 6,5 i 8 dies després. Una banda de ±5 punts al voltant del 50 % a 7,4 dies no ho té en compte. El test, no el codi, era el que fallava.

## Correcció

La banda del test passa a 35–65 % amb un comentari que explica el per què (el quart cau 6,5–8 dies després de la lluna nova). El codi no va canviar.

## Test de regressió

El mateix test, corregit: `test_a_week_after_the_new_moon_it_is_a_half_moon`.

## Lliçó

Cas aïllat: una expectativa numèrica d'un fenomen físic s'ha de derivar de la font (efemèrides o la mida real de la variació), no de la intuïció «una setmana és la meitat del cicle». Ja ho recull la retroalimentació dels errors de càlcul manual anteriors; no cal cap canvi de skill ni de convenció.
