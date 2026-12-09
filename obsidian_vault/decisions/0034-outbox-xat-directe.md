---
titol: "Outbox transaccional per al xat directe"
tipus: adr
estat: acceptada
data: "2026-11-26"
us: ["TG-65", "TG-81"]
font: "TG-65 i decisions de la persona responsable durant la sessió del 2026-11-22; TG-81 (#711): l'outbox espera el veredicte (07/12/2026); TG-81 (#714): esmena formal (08/12/2026)"
etiquetes: [adr, xat, postgres, redis, outbox]
---

# ADR-0034 · Outbox transaccional per al xat directe

> [!info] Actualització (TG-101, 03/12/2026)
> [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]: quan TG-81 connecti el moderador real, un missatge directe pendent o marcat no es difondrà. L'encaix amb l'outbox el defineix TG-81 a la tasca 5/8: les entrades de missatges `pending` no entren al lot, només es lliura i es notifica l'aprovat, i un missatge `in_review` es tanca com a lliurat sense lliurar ni push ([[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]]).

## Context

PostgreSQL i Redis Pub/Sub no comparteixen una transacció. No es pot garantir que el missatge es desi si i només si es publica quan hi ha caigudes o temps d'espera amb resultat desconegut. El criteri 14 de TG-65 exigia aquesta garantia; la persona responsable ha triat explícitament el compromís següent.

## Decisió

Desar el missatge i una entrada de sortida en una mateixa transacció PostgreSQL. Un despachador recupera i reintenta les entrades pendents. L'acceptació confirma persistència, no entrega; la publicació pot repetir-se i el client ha de deduplicar pel identificador estable del missatge. Si Redis no està disponible en comprovar el límit de freqüència, l'enviament es rebutja abans de desar-lo. Si un bloqueig es completa abans del despatx, la difusió pendent es cancel·la i l'historial es conserva.

## Conseqüències

### Positives

- Una fallada de publicació posterior a l'acceptació deixa una entrada recuperable.
- Missatge i entrada de sortida es confirmen o es desfan conjuntament.

### Negatives (assumides)

- Durant una caiguda posterior al control del límit, el missatge pot quedar desat sense haver-se difós, a diferència del text literal del criteri 14.
- La publicació és com a mínim una vegada, no exactament una; Pub/Sub tampoc garanteix l'entrega a clients desconnectats, que recuperen l'historial.
- Cal coordinar el bloqueig amb el despatx i mantenir actiu el mecanisme de reintents.

## Alternatives descartades

- Publicar abans o després de desar sense outbox: una caiguda entre operacions pot deixar-les inconsistents sense recuperació durable.
- Exigir atomicitat entre PostgreSQL i Redis Pub/Sub: no està disponible amb les interfícies actuals.

## Actualització (revisió de la PR 151)

- **Cursor del despachador.** L'escaneig pagina per `(attempts, message_id)`; en arribar al final de la cua (lot més curt que `BATCH_SIZE`) el cursor es reinicia, de manera que un missatge nou (`attempts = 0`) no queda mai per sota del cursor d'un missatge que falla sempre.
- **`dm.typing` a l'abast de TG-65.** L'indicador d'escriptura efímer entra a l'abast de TG-65 per acceptació del PO. L'autorització (participant i bloqueig en tots dos sentits) és al cas d'ús `DirectChatService.typing_recipient`; el handler WebSocket només valida el frame, aplica el límit propi (`ratelimit:dm-typing:<user_id>`) i publica. No pren el pair lock: és un senyal efímer i una cursa amb un bloqueig deixa passar, com a molt, un frame.
- **Criteri 14 amb Redis caigut:** el missatge es desa i l'outbox el difon quan Redis torna; el REST demana Redis per validar la sessió ([[0008-google-oauth2-pkce-jwks-i-sessio-propia]]), de manera que sense Redis no s'hi pot enviar res.

> [!note] Abast confirmat
> L'abast de `dm.typing` dins de TG-65 queda confirmat (26/11/2026) per la persona responsable.

## Actualització (TG-81)

Amb la moderació asíncrona ([[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]], [[0047-cua-persistent-de-moderacio-amb-un-sol-worker]]), el missatge, l'entrada de l'outbox i la fila de la cua de moderació es desen en la mateixa transacció. L'outbox espera el veredicte:

- **Les entrades de missatges `pending` no entren al lot**, perquè no ocupin el lot ni el cursor del despachador.
- **Només es lliura i es notifica (push) l'aprovat** que no està ocult.
- **Un missatge `in_review` es tanca com a lliurat sense lliurament ni push**, com un missatge ocult (TG-740). Si la revisió humana l'aprova més endavant, no es lliurarà en directe (risc acceptat).

Detall a [[model-de-domini#Difusió i lectures (TG-81, tasca 5/8)]].

## US de Taiga relacionades

- TG-65
- TG-81 (moderació asíncrona)

## Enllaços

- [[0030-protocol-websocket-i-revocacio-per-pub-sub]]
- [[0033-xat-per-esdeveniment-sala-missatge-i-flux]]
- [[0038-xat-per-sortida-sala-generalitzada-i-participants]] (xat de sortida, no passa per l'outbox)
- [[postgres]] i [[redis]]
