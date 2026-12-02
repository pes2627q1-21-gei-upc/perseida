---
titol: "TG-75: un enviament sense cap dispositiu assolit es comptava com a enviat"
tipus: error-testing
estat: corregit
data: "2026-12-02"
us: ["TG-75"]
font: "Sessió de TG-75 (02/12/2026); review de la PR del servei (TG-773)"
fase: review
capa: backend
regressio: "backend/tests/unit/application/test_event_notification_service.py::test_tg75_zero_devices_reached_is_marked_failed_and_counted_as_error"
commit: "d30856bf"
llico: cap
etiquetes: [error-testing]
---

# TG-75: un enviament sense cap dispositiu assolit es comptava com a enviat

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Si `PushService.send_to_user` retornava 0 (l'usuari sense dispositius, o tots els tokens invàlids), el registre quedava `sent` i el resum comptava un avís enviat, encara que ningú l'hagués rebut.

## Causa

El primer disseny només considerava un enviament fallit quan la crida llançava una excepció; el retorn 0 («cap dispositiu assolit») s'interpretava com a èxit.

## Correcció

`reached == 0` marca l'entrada `failed` (motiu `NoDevicesReached`) i compta com a error, sense reintentar ([[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]]). Commit `d30856bf`, després del `test:` `e4d119ef`.

## Test de regressió

El test indicat a `regressio`.

## Lliçó

Cap de nova: en comptar un resultat com a èxit, comprovar-ne el valor retornat i no només l'absència d'excepció.
