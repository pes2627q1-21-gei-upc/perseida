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
- **Un error en publicar el missatge** arriba al client com qualsevol error del servidor; el repte ja s'ha desat.

## Pendent

- PR 3: l'app (pantalla de joc, botó «Repta» i targetes al xat) (#767-#769) i la verificació final (#770).
