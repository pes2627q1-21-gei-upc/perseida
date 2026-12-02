---
titol: "TG-75: una preferència sense categories no mana sobre la subscripció (reminder_lead_times)"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026); review de la PR del domini (TG-771)"
fase: review
capa: backend
regressio: "backend/tests/unit/domain/notifications/test_reminders.py::test_tg75_a_preference_without_categories_is_off_even_with_lead_times"
commit: "7f4156a1"
llico: cap
etiquetes: [error-testing]
---

# TG-75: una preferència sense categories no mana sobre la subscripció (reminder_lead_times)

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Un usuari amb les notificacions apagades (preferència sense categories) però subscrit a un esdeveniment podia rebre el recordatori, contra la decisió de producte «apagat mana sobre la subscripció».

## Causa

`reminder_lead_times` tornava les `lead_times` de la preferència sense mirar les categories. Es pressuposava que una preferència sense categories no tenia antelacions, però el domini i l'API permeten `categories=[]` amb `lead_times` no buides (només exigeixen antelacions quan hi ha categories). Els tests només cobrien el cas amb `lead_times=[]`.

## Correcció

`reminder_lead_times` retorna cap antelació si la preferència no té categories (`7f4156a1`, després del test en vermell `fb4b8912`). Decisió a [[0039-recordatoris-d-esdeveniments-amb-el-planificador]].

## Test de regressió

`backend/tests/unit/domain/notifications/test_reminders.py::test_tg75_notifications_off_wins_over_a_subscription` i `::test_tg75_a_preference_without_categories_is_off_even_with_lead_times`.

## Lliçó

Cap de nova (la convenció de provar estats límit ja hi és): quan una regla de producte diu «X mana sobre Y», cal un test per a cada estat que l'API deixa construir, no només per als que el cas feliç genera.
