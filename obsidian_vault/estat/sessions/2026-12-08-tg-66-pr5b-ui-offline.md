---
titol: "TG-66 PR 5b: UI offline"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-66", "TG-793", "TG-794", "TG-795"]
font: "Taiga TG-66, tasques #793, #794 i #795; branca feature/TG-66-5b-ui-offline"
etiquetes: [sessio, offline, frontend]
---

# Sessió 2026-12-08 · TG-66 PR 5b (UI offline)

## Objectiu

Pendents, fallides, conflictes i frescor de les dades. Detall a [[frontend#Mode offline]].

## Què s'ha fet

- Tests en vermell (`325ed4a6`), ajust de tipus dels tests (`ff7a0f8e`) i implementació (`c6995344`).
- `pnpm typecheck` net. Jest dels tests relacionats amb els fitxers canviats: 142 suites i 2035 tests verds.
- `events.search` entra a la llista blanca, amb el test en vermell abans del codi.
- Les propietats del last-write-wins i els tests d'integració del backend ja hi eren (`test_last_write_wins.py`, `test_outing_repository_lww.py`, `test_post_repository_lww.py`).

## Decisions preses

- Els textos nous (`offline.*` i `errors.STALE_WRITE`), redactats per l'agent, els ha aprovat la persona.
- La persona decideix desar el llistat de l'agenda, encara que amb «A prop meu» la posició quedi al dispositiu fins al tancament de sessió.
- La concreció de la decisió s'afegeix a [[0011-client-offline-sqlite-last-write-wins]] en lloc d'obrir una ADR nova.

## Pendent / següents passos

- [ ] Mutation testing de 5a i 5b: comprovar-lo a la CI de les PR (decisió de la persona). En local, la passada inicial va superar els 5 minuts i el segon intent es va aturar per falta de memòria.
- [ ] Prova manual en mode avió (Android) i sense xarxa (web), tasca #794.
- [ ] Revisió visual a mòbil i web.

## US de Taiga

- TG-66
