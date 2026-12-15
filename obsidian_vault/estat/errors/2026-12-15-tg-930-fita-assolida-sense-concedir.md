---
titol: "Una fita amb la meta assolida es quedava bloquejada a 1/1"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-930"]
font: "Review de la PR #334 i prova manual de la US #861"
fase: review
capa: backend
regressio: "backend/tests/unit/application/achievements/test_achievement_service.py::test_listing_awards_the_achievement_whose_goal_is_already_reached"
commit:
llico: cap
etiquetes: [error-testing, fites]
---

# Una fita amb la meta assolida es quedava bloquejada a 1/1

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A Fites, la targeta d'una categoria es quedava a 1/1 i la insígnia guanyada sortia amb cadenat a «Veure més», sense poder-se compartir.

## Causa

`AchievementService.list_progress` calcula `current` amb els totals històrics, però `unlocked` surt de `user_achievements`, que només s'escriu quan l'usuari fa una acció nova. Si ja havia arribat a la meta abans de la TG-862, o si falla l'avís de l'activitat (que només deixa un log), la fita queda a 1/1 i bloquejada. Primer es va tapar només al frontend (la targeta passava a la següent); la review va assenyalar que la insígnia continuava sense concedir-se.

## Correcció

Al backend, `list_progress` concedeix, de forma idempotent, les fites bloquejades el valor actual de les quals ja arriba a la meta. Al frontend, `categoryProgress` salta les bloquejades amb la meta assolida.

## Test de regressió

`backend/tests/unit/application/achievements/test_achievement_service.py::test_listing_awards_the_achievement_whose_goal_is_already_reached`, més un test que no concedeix dues vegades i un altre que no concedeix res si no hi ha meta assolida. Al frontend, `categoryProgress.test.ts` (TG-930).

## Lliçó

Cap canvi de skill ni de convenció: cas aïllat. Quan una dada mostrada (`current`) i una de guardada (`unlocked`) surten de fonts diferents, cal una recuperació que les reconciliï, com `_catch_up` del minijoc.
