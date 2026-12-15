---
titol: "Avisos socials i de la imatge del dia: push best effort i un sol enviament diari"
tipus: adr
estat: acceptada
data: "2026-12-14"
us: ["TG-864"]
font: "TG-864 (tasques #876 a #878) i decisions de la persona responsable de la US (14/12/2026); backend/app/infrastructure/notifications/, backend/app/application/notifications/daily_image_notification_service.py i backend/app/infrastructure/scheduler/jobs.py"
etiquetes: [adr, notificacions, push, backend, planificador]
---

# ADR-0051 · Avisos socials i de la imatge del dia

## Context

TG-864 demana avisar quan algú et segueix, quan et voten una foto i quan hi ha una nova imatge del dia. Els dos primers els provoca una persona; el tercer no el provoca ningú i cal que el servidor el detecti. Els interruptors venen de [[0050-interruptors-per-tipus-d-avis-sense-proximitat]].

## Decisió

### Seguidors i vots

- El push s'envia **després de respondre** (`BackgroundTasks`), amb `SocialPush` (`infrastructure/notifications/social_push.py`): mira l'interruptor del destinatari, escriu en el seu idioma i és **best effort**, sense reintents.
- **Seguidor:** només quan el seguiment és nou. Deixar de seguir i tornar a seguir avisa una altra vegada.
- **Vot:** només quan el vot canvia: és nou o passa a una altra foto. El mateix vot rebut dues vegades no avisa; retirar-lo i tornar-lo a posar sí.
- **Bloqueig:** un vot d'algú que l'autor té bloquejat no l'avisa (el vot sí que compta). Si no es pot consultar el bloqueig, tampoc s'envia. El seguiment no cal filtrar-lo: un bloqueig ja l'impedeix.
- `data`: `{type: new_follower, user_id}` i `{type: photo_vote, event_id}`.

### Imatge del dia

- Tasca `daily-image` del planificador, amb el mateix període que els recordatoris (300 s).
- S'envia **entre les 10:00 i les 22:00 d'Europe/Madrid** i només quan la data de la imatge publicada és la d'avui. Fora d'aquestes hores no es crida la NASA.
- La taula `daily_image_notices` guarda els dies avisats. El dia es **reserva abans d'enviar**: com a molt un enviament per dia, encara que el procés es reiniciï.
- Una fallada abans de reservar (NASA o base de dades) es torna a provar; un push que falla per a una persona no.
- Destinataris: comptes actius, amb dispositiu registrat i sense l'interruptor apagat.
- `data`: `{type: daily_image, date}`.

## Conseqüències

- Si el procés cau a mig enviament, qui quedava no rep l'avís d'aquell dia.
- L'hora és la d'Espanya per a tothom; no es guarda el fus de cada persona.
- En el primer desplegament, si és dins l'horari, l'avís surt a la primera execució.
- Algú pot provocar avisos repetits seguint i deixant de seguir, o retirant i tornant a posar el vot. S'accepta; hi ha el límit de peticions del proxy al seguiment ([[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]]) i l'interruptor del destinatari.
- En tocar l'avís, l'app obre el perfil, l'esdeveniment o la imatge ([[frontend#Tocar un avís (TG-75, TG-864)]]).

## Alternatives descartades

- **No repetir l'avís del mateix seguidor o del mateix vot:** la responsable va preferir que avisi.
- **Un *cron* a les 10:00:** si l'API estigués caiguda o la NASA anés tard, es perdria el dia.
- **Reservar després d'enviar:** un reinici repetiria l'avís a tothom.

## Enllaços

- [[0036-notificacions-push-amb-fcm-directe-i-registre-de-tokens]], [[0040-recordatoris-d-esdeveniments-amb-el-planificador]]
- [[model-de-domini#Avisos socials i de la imatge del dia (implementat)]], [[backend-hexagonal#Planificador]]
