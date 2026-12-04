---
titol: "Sessió 2026-12-04: minijoc d'astronomia amb reptes, backend (TG-97, PR 1 de 3)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-97"]
font: "Taiga: TG-97 i tasques #760-#764 i #766; TG-65 (xat directe); TG-58 (fites)"
etiquetes: [sessio, backend, minijoc, fites]
---

# Sessió 2026-12-04 · Minijoc amb reptes, backend (TG-97)

## Objectiu

Primer PR de TG-97: el joc al servidor (repte, ronda, puntuació, caducitat, rècord i fites). Els missatges al xat directe i l'app van en dos PR més.

## Què s'ha fet

- **Domini (#760, #761):** mòdul nou `minigame`. `Challenge` amb la ronda de 10 preguntes, `Play` amb l'inici i la puntuació, resultat i caducitat de 48 hores; `pick_round` alterna els temes i `beats_record` decideix el rècord. Vegeu [[model-de-domini#Minijoc amb reptes (implementat al backend)]].
- **Banc (#762):** 45 preguntes pròpies (15 de constel·lacions, 15 de planetes i 15 de fenòmens) a `questions.json`, en ca/es/en, amb ids uuid7 fixos i l'opció correcta repartida entre les quatre posicions.
- **Persistència (#763):** taules `minigame_challenges` i `minigame_plays` (migració amb downgrade) i `SqlChallengeRepository`; `SqlChallengeAudience` llegeix les converses i els bloquejos del xat directe.
- **Servei i endpoints (#764):** `MinigameService` i `/api/minigame/*` (vegeu [[api#Minijoc amb reptes (TG-97)]]). Codis nous `MINIGAME_*` al catàleg i als tres locales.
- **Fites (#766):** el servei informa `minigame_challenge_sent`, `minigame_played`, `minigame_record_beaten` i `minigame_won` per `ActivityLog`.
- **Proves:** unitàries del domini, el servei, el router, el banc i la dependència; integració del repositori i de l'audiència contra PostgreSQL dins d'una transacció que es desfà.

## Decisions

- **Banc en un fitxer, no a la base de dades:** només es llegeix i no té relacions; es carrega un cop al lifespan, sense estat global de mòdul (ADR-0017). Les preguntes no es treuen ni canvien d'id, perquè els reptes en guarden els ids.
- **Temps controlat pel servidor:** l'inici es fixa en donar la ronda; tornar-la a demanar no dona més temps. Respostes fora del minut (més 5 segons de marge per a la xarxa) compten 0. Sense límit de temps no hi ha tope (WCAG 2.2.1).
- **Només entre usuaris amb conversa directa i sense bloqueig:** com demana la US (reptes sense conversa prèvia, fora d'abast).

## Primera ronda de review (04/12/2026)

- **Migració:** la de TG-97 penja ara de la de TG-78 (`b7d2e5f8a031`), que també penjava de `e5a2c8f1b7d3`; un test comprova l'ordre i que hi ha un sol head.
- **Partida començada abans de caducar:** es pot acabar encara que el repte caduqui mentrestant, també sense límit de temps; així ningú perd una partida a mitges.
- **Sense límit de temps i el rival:** el missatge de resultat del xat (PR 2) dirà si algú ha jugat sense límit.

## Pendent

- PR 2: missatges de repte i de resultat a l'històric del xat directe (#765).
- PR 3: l'app (pantalla de joc, botó «Repta» i targetes al xat) (#767-#769) i la verificació final (#770).
- Aprovar a la review els textos dels codis `MINIGAME_*`.
