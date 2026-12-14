---
titol: "Sessió 2026-12-14: afegir una sortida al calendari (TG-923)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-868", "TG-923"]
font: "Branca feature/TG-868-calendari-sortida; maqueta de l'autora"
etiquetes: [sessio, frontend, backend, sortides]
---

# Sessió 2026-12-14 · Calendari de la sortida (TG-923)

## Què s'ha fet

- `GET /api/outings/{id}/calendar.ics`, amb sessió: títol, dates i lloc, sense descripció. Detall a [[api]].
- Botó «Calendari» a la barra d'accions del detall; la descàrrega i el full de compartir són els dels esdeveniments (`shared/calendar/handIcs`). Detall a [[frontend]].
- Icones i separador de la barra ajustats a la maqueta (icona de calendari pròpia).

## Pendent

- [ ] Provar el calendari al mòbil.
- [ ] Mutation testing i cobertura: els comprovarà la CI.

## Canvi posterior: review de la PR 331 (15/12/2026)

La review va detectar que `GET /api/outings/{outing_id}/calendar.ics` no comprovava l'estat del compte: un compte suspès o esborrat amb el token encara vàlid podia baixar el fitxer. Ara crida `get_profile`, com el detall, i respon 403. El calendari dels esdeveniments és públic i no canvia.
