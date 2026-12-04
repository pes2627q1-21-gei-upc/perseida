---
titol: "La mesura no s'executava a la VM: kernel sense memory.peak"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-101"]
font: "Prova manual a la VM (04/12/2026); branca feature/TG-101-moderation-compose"
fase: prova-manual
capa: infra
regressio: "infra/scripts/test_measure_moderation.py"
commit: 88ab2a2c
llico: convencio
etiquetes: [error-testing, moderacio, docker]
---

# La mesura no s'executava a la VM per la manca de memory.peak

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la VM, `measure_moderation.py` va sortir amb «No es pot llegir memory.peak» sense mesurar res.

## Causa

El kernel de la VM és 5.15 i `memory.peak` arriba amb el 5.19. No es va comprovar el kernel de la VM i el `docker` fals de les proves oferia sempre el fitxer.

## Correcció

La memòria es jutja amb `max` de `memory.events` i un límit de 2252 MiB per al contenidor mesurat. Cap contenidor llegeix `memory.peak`. Vegeu [[moderation]].

(Nota del 04/12/2026: aquesta regla s'ha substituït després; vegeu [[moderation#Mesura de càrrega i criteri de memòria]].)

## Test de regressió

- `infra/scripts/test_measure_moderation.py::MemoryEventsVerdictTest::test_tg101_complies_without_reading_memory_peak`
- `infra/scripts/test_measure_moderation.py::LoaderWithoutMemoryPeakTest::test_tg101_load_ends_with_done_without_memory_peak`
- `infra/scripts/test_measure_moderation.py::CleanupTest::test_tg101_leaves_nothing_when_memory_events_is_unreadable`

## Lliçó

Un doble d'infraestructura ha de reproduir la versió de producció: el `docker` fals ara es comporta com un kernel 5.15. La lliçó s'ha afegit a [[testing#Retroalimentació dels errors trobats (TG-657)]], aprovada per la persona responsable (04/12/2026).
