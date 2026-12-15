---
titol: "TG-868: l'.ics d'una sortida sense durada tenia DTEND igual a DTSTART"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-868", "TG-923"]
font: "Review d'AlexGa03 a la PR #331"
fase: review
capa: backend
regressio: "backend/tests/unit/infrastructure/outings/test_outing_calendar.py::test_tg868_an_outing_that_ends_when_it_starts_gets_a_one_hour_block"
commit:
llico: cap
etiquetes: [error-testing]
---

# Una sortida que acaba quan comença donava un `.ics` invàlid

## Símptoma

Amb `ends_at` igual a `starts_at`, l'`.ics` portava `DTEND` igual a `DTSTART`, que incompleix RFC 5545 §3.6.1.

## Causa

El domini permet que una sortida acabi quan comença. L'adaptador de les sortides es va escriure a partir del dels esdeveniments sense portar-ne la regla dels instantanis, i els tests només provaven sortides de dues hores.

## Correcció

`DTEND` passa a ser l'inici + 1 hora (`INSTANT_OUTING_DURATION`), com als esdeveniments.

## Test de regressió

`test_tg868_an_outing_that_ends_when_it_starts_gets_a_one_hour_block`; `test_tg868_a_short_outing_keeps_its_own_end` comprova que una sortida curta conserva el seu final.

## Lliçó

Cas aïllat. En adaptar un renderitzador existent cal portar-ne també els casos límit i els tests.
