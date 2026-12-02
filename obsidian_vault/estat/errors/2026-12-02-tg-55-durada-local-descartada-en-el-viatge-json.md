---
titol: "TG-55: la durada de l'eclipsi local es descartava en silenci en el viatge per JSON"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-55"]
font: "Sessió de TG-55 (02/12/2026), adaptador de l'USNO local (backend, PR2)"
fase: roig-inesperat
capa: backend
regressio: "backend/tests/unit/domain/events/test_technical_data.py::test_tg55_a_local_circumstance_survives_a_json_round_trip"
commit: "6652dedb"
llico: convencio
etiquetes: [error-testing]
---

# TG-55: la durada de l'eclipsi local es descartava en silenci en el viatge per JSON

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

`SolarEclipseLocal` perdia la `duration` quan el valor passava per la cache de Redis: en un encert de cache la fitxa tornava la durada a `null`, mentre que la primera resposta (sense cache) sí que la portava. Cap error ni excepció: la dada desapareixia sense rastre.

## Causa

El control de rang de la durada (`lambda value: value >= timedelta(0)`) s'executa en un `model_validator(mode="before")`, abans que Pydantic converteixi res. Un `timedelta` serialitzat a JSON és text ISO 8601 (`"PT1M44S"`), i comparar un text amb un `timedelta` llança `TypeError`. El `_passes` de la classe base captura el `TypeError` i el tracta com «fora de rang»: la durada es descartava a `None` amb un avís, per a un valor del tot vàlid. El validador només s'havia provat amb l'objecte Python, mai amb la forma serialitzada.

## Correcció

`_not_negative_duration` interpreta el valor amb `TypeAdapter(timedelta)` abans de comparar-lo, de manera que accepta tant un `timedelta` com el text ISO 8601, i descarta una durada negativa o que no es pot llegir.

## Test de regressió

`test_tg55_a_local_circumstance_survives_a_json_round_trip` (`SolarEclipseLocal` → `model_dump_json` → `model_validate_json` és igual a l'original) i `test_tg55_a_negative_duration_in_json_is_discarded`, al mateix fitxer. Un test d'integració contra Redis real (`test_usno_local_redis.py`) cobreix l'encert de cache.

## Lliçó

Un validador `before` rep el valor **tal com arriba**, no tipat: ha de gestionar també les formes serialitzades (text ISO 8601, `str` en lloc de `date`, etc.), perquè la cache i l'API les hi porten. I un `except TypeError` que converteix l'error en «descarta el valor» amaga un bug com a dada absent: cada validador que descarta ha de tenir un test de viatge d'anada i tornada per JSON. Proposta de convenció pendent d'aprovar (vegeu la sessió).
