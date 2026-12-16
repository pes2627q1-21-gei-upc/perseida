---
titol: "Sessió 2026-12-07: missatges de repte i de resultat al xat directe (TG-97, PR 2 de 3)"
tipus: sessio
estat: vigent
data: "2026-12-07"
us: ["TG-97"]
font: "Taiga: TG-97 i tasca #765; TG-65 (xat directe); review de la PR #242 (sense límit de temps al resultat)"
etiquetes: [sessio, backend, minijoc, xat-directe]
---

# Sessió 2026-12-07 · Missatges del minijoc al xat directe (TG-97)

## Objectiu

Segon PR de TG-97: el repte i el resultat apareixen a l'històric del xat directe dels dos jugadors (criteris 1 i 3).

## Què s'ha fet

- **Xat directe:** `DirectMessage` té `kind` (`text`, `minigame_challenge`, `minigame_result`) i `minigame_challenge_id`, amb la regla que només els del minijoc apunten a un repte (domini i restriccions de la base de dades). Migració amb downgrade; l'historial i les converses els retornen, i el frame `dm.message` porta el tipus només als del minijoc.
- **`post_minigame_message`:** el servidor escriu el text, així que no passa pel límit d'enviament ni per la moderació. Una clau fixa per repte i tipus el fa idempotent. Si hi ha un bloqueig, no publica res.
- **Minijoc:** port `ChallengeAnnouncer` i adaptador `DirectChatChallengeAnnouncer`. El repte l'envia qui repta; el resultat, el jugador que acaba l'últim (el mateix per a dues peticions alhora, així no surt dos cops). El text va en l'idioma de qui el rep i diu qui ha jugat sense límit de temps. `result` de l'API afegeix `challenger_untimed` i `opponent_untimed`.
- Vegeu [[api#Minijoc amb reptes (TG-97)]] i [[api#Xat directe (TG-65)]].

## Decisions

- **Sense clau forana a `minigame_challenges`:** la taula és del minijoc; el xat directe només en guarda l'id.
- **Text en l'idioma de qui el rep:** la notificació push en mostra el text; l'app el dibuixa com una targeta traduïda segons el tipus (PR 3).
- **Un error en publicar el missatge** ja no fa fallar la petició (vegeu «Canvis de la review»): el repte o la partida ja s'han desat, l'error queda al log i el missatge es torna a publicar en llegir el repte.

## Canvis de la review (Raquel, 10/12/2026)

- **Unicitat pròpia:** un missatge del minijoc és únic per `(minigame_challenge_id, kind)` (índex únic parcial `ix_direct_messages_minigame`, `WHERE kind <> 'text'`), i el seu `client_message_id` és aleatori. Abans era `uuid5` del tipus i el repte: un jugador el podia calcular i enviar abans un text amb aquella clau, i el resultat no sortia mai.
- **Un error del xat no fa fallar el repte ni la partida:** si el missatge no es pot publicar, es registra un avís i la petició respon igualment; llegir el repte (`GET`) torna a publicar els missatges que faltin (un sol cop cadascun, per la unicitat). Un repte caducat no es publica tard.

## Canvis de la review (Manel, 12/12/2026)

- **Errors de la base de dades mapejats (ADR-0018):** el repositori i l'audiència del minijoc obren la sessió amb `database_session`; les fites (`DatabaseErrorsActivityLog`) i la lectura de l'idioma a l'anunciador fan servir `database_errors`. Així, un cop desat el repte, una base de dades caiguda arriba al servei com `ExternalServiceError` i no fa fallar la petició (abans, el reintent en creava un segon).
- **Fites recuperades en llegir el repte (`_catch_up`):** `GET /api/minigame/challenges/{id}` torna a enviar a les fites els totals de qui llegeix (reptes enviats, partides, rècords i victòries; un total 0 no s'envia). Les activitats porten el total, de manera que repetir-les només desbloqueja el que un registre fallit s'havia deixat. Limitació: es posen al dia quan el jugador torna a obrir el repte (o en juga un altre).
- **Límit de reptes:** 5 cada 10 minuts per usuari (`RedisSendRateLimiter`, prefix `minigame`); el sisè dona 429 `RATE_LIMITED`. Fail-open si Redis no respon (ADR-0005), com les escriptures de publicacions. Un repte a algú amb qui no es pot jugar no compta.
- **`last_message_kind`** a la llista de converses: un missatge del minijoc es desa en l'idioma de qui el rep, i l'app en tradueix la previsualització segons el tipus.
- **`seconds_left`** a la ronda: els segons que queden pel rellotge del servidor, d'on l'app compta enrere (el del mòbil pot anar desajustat; review de la #285).

## Canvis de la review (Oriol, 11/12/2026)

- **Rècord sense curses:** `finish_play` pren un bloqueig consultiu per jugador (`pg_advisory_xact_lock`) i decideix el rècord dins la mateixa transacció que desa la partida.

## Pendent

- PR 3: l'app (pantalla de joc, botó «Repta» i targetes al xat) (#767-#769) i la verificació final (#770).
