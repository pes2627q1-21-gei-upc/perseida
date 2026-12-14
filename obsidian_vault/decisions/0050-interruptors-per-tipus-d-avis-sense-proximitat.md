---
titol: "Preferències de notificació: un interruptor per tipus d'avís i sense filtre de proximitat"
tipus: adr
estat: acceptada
data: "2026-12-14"
us: ["TG-864"]
font: "TG-864 (tasques #875 i #879) i decisions de la persona responsable de la US (13 i 14/12/2026); backend/app/domain/notifications/ i backend/app/infrastructure/notifications/"
etiquetes: [adr, notificacions, push, backend]
---

# ADR-0050 · Un interruptor per tipus d'avís i sense filtre de proximitat

## Context

TG-74 va deixar les preferències amb categories d'esdeveniment, antelacions i un filtre de proximitat (punt i radi). TG-864 demana poder triar també altres avisos (seguidors, vots a les fotos, imatge del dia i missatges privats). El radi només afectava els esdeveniments amb ubicació, que avui són els llançaments.

## Decisió

- La preferència guanya quatre interruptors, **activats per defecte**: `new_followers`, `photo_votes`, `daily_image` i `direct_messages`. Els esdeveniments no en tenen: sense categories, estan apagats.
- **S'elimina el filtre de proximitat.** La migració `c2d8f4a7b910` esborra `latitude`, `longitude` i `radius_km`; les ubicacions desades es perden (el *downgrade* torna les columnes buides).
- **Compatibilitat amb l'app sense actualitzar:** `PUT` encara accepta `location` i no la desa, les respostes la tornen `null`, i un interruptor que no s'envia conserva el valor desat.
- **Missatges privats:** `FcmPushNotifier` mira l'interruptor del destinatari. Si no es pot llegir, **no s'envia** el push; el missatge s'ha desat i s'entrega igualment al xat.

## Conseqüències

- Els recordatoris i `list_matching` filtren només per categoria; substitueix la condició de radi de [[0040-recordatoris-d-esdeveniments-amb-el-planificador]].
- Es retira la proximitat lliurada a TG-74. El filtre «a prop meu» de la llista d'esdeveniments no canvia.
- L'enviament dels avisos de seguidors, vots i imatge del dia es decideix a [[0051-avisos-socials-i-de-la-imatge-del-dia]].
- El camp obsolet `location` es podrà treure quan no quedin apps antigues.

## Alternatives descartades

- **Conservar el radi i canviar-ne els valors:** la responsable va preferir treure'l.
- **Un interruptor propi per als esdeveniments:** duplicaria «cap categoria».
- **Eliminar `location` de l'API de cop:** l'app instal·lada rebria un 422 en desar.

## Enllaços

- [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]], [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]
- [[model-de-domini#Preferències de notificació (implementat)]], [[api#Preferències de notificació (TG-74, TG-864)]]
