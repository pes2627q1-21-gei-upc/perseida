---
titol: "Sessió 2026-12-09: vot de la millor foto de cada esdeveniment (TG-67)"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-67"]
font: "Taiga: TG-67 i tasques #850-#855; TG-96 (imatges de les publicacions)"
etiquetes: [sessio, backend, frontend, publicacions]
---

# Sessió 2026-12-09 · Vot de la millor foto (TG-67)

## Objectiu

Votar la millor foto que s'ha enviat a un esdeveniment i destacar-la a la fitxa. La US no tenia descripció: els criteris s'han escrit en aquesta sessió.

## Què s'ha fet

- **Domini (#850):** `PhotoVote.cast` (foto del mateix esdeveniment, amb imatge i d'una altra persona) i `best_photo` (més vots; si hi ha empat, la més antiga i, després, l'id més baix).
- **Persistència (#851):** taula `photo_votes`, migració amb downgrade i `SqlPhotoVoteRepository`.
- **Servei i endpoints (#852):** `PhotoVoteService`, `PUT`/`DELETE /api/events/{id}/photo-vote` i `GET /api/events/{id}/best-photo`; les publicacions porten `votes_count` i `voted_by_me`. Codis `PHOTO_VOTE_*` al catàleg i als locales. Vegeu [[api#Publicacions d'esdeveniment (TG-628)]].
- **App (#853, #854):** botó «Vota» i recompte a les publicacions amb foto, i la millor foto destacada a dalt. Vegeu [[frontend#Publicacions d'esdeveniment (TG-628)]].

## Decisions

- **Un vot per persona i esdeveniment, sense data de tancament** (decisió de Xavi, 09/12/2026).
- **Dins del mòdul de publicacions:** el vot no té sentit sense la publicació, i així no cal cap contracte nou d'import-linter.
- **El vot només amb connexió:** no va a la cua offline; sense xarxa falla i la llista torna com era.

## Pendent

- Verificació final i review (#855).
