---
titol: "TG-80: es podia llegir l'extracte d'un missatge de xat d'una sala sense accés"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-80"]
font: "Review de la PR #200 (feature/TG-80-denuncies-backend), canvis sol·licitats per seguretat"
fase: review
capa: infra
regressio: "backend/tests/integration/reports/test_reportable_content.py::test_a_message_of_an_event_chat_is_hidden_without_a_subscription"
commit: "a5c78d2c"
llico: cap
etiquetes: [error-testing, seguretat]
---

# TG-80: es podia llegir l'extracte d'un missatge de xat d'una sala sense accés

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Una persona autenticada que coneixia l'id d'un missatge d'un xat on no és (no està subscrita a l'esdeveniment o no participa a la sortida) podia denunciar-lo amb `POST /api/reports` i rebre'n el text a `content_excerpt`. Era una fuga de lectura d'una sala privada.

## Causa

A `SqlReportableContent` (`backend/app/infrastructure/reports/content.py`), la consulta `_chat_message` filtrava només per `ChatMessageRow.id` i no feia servir `reporter_id`. `_direct_message` sí que comprovava l'accés, però la regla d'accés del xat (`ChatService._has_access`) no s'havia traslladat a l'adaptador de denúncies. Els tests només comprovaven el cas amb accés i el de l'id inexistent.

## Correcció

`_chat_message` fa un join amb `chat_rooms` i exigeix un `EXISTS` sobre `event_subscriptions` o sobre `outing_participants` per a qui denuncia. Si no hi ha accés, retorna `None`: el mateix 404 `REPORTED_CONTENT_NOT_FOUND` que un id inexistent. La descripció de l'endpoint, el docstring del port `ReportableContent.find`, [[api]] i [[model-de-domini]] ho expliquen.

## Test de regressió

A `backend/tests/integration/reports/test_reportable_content.py`: `test_a_message_of_an_event_chat_is_hidden_without_a_subscription` i `test_a_message_of_an_outing_chat_is_hidden_without_taking_part`. A `test_reports_api.py`: `test_a_chat_message_of_a_room_without_access_is_the_same_404`, que també comprova que l'extracte no surt a la resposta.

## Lliçó

És la primera vegada, així que cap skill canvia. Si es repeteix (un adaptador que llegeix contingut d'una altra feature sense la seva regla d'accés), caldrà afegir a `backend-adaptador` un punt obligatori: tota lectura que retorna contingut d'una sala o conversa privada aplica la regla d'accés de la feature propietària, i es prova amb una persona sense accés.
