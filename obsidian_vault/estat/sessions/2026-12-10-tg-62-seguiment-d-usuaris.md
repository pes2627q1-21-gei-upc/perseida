---
titol: "Sessió 2026-12-10: seguiment i deixar de seguir usuaris (TG-62)"
tipus: sessio
estat: vigent
data: "2026-12-10"
us: ["TG-62"]
font: "Implementació de la US TG-62 amb la skill implementar-us (09 i 10/12/2026)"
etiquetes: [sessio, sprint-3, seguiment, offline, frontend, backend]
---

# Sessió 2026-12-10 · Seguiment d'usuaris (TG-62)

## Objectiu

Portar TG-62 de cap a cap: seguir i deixar de seguir des de qualsevol lloc on es veu un usuari, integrat amb la cua offline de TG-66. Decisions a [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]].

## Què s'ha fet

- **Stack de 6 PR** apilades sobre `develop`, en TDD estricte (`test:` en vermell abans de cada `feat:`): 1 domini i taula `follows` (#287), 2 servei, API i fites (#288), 3 cua offline i dades (#289), 4a botó i perfil públic (#291), 4b targeta ràpida (#292) i 5 perfil propi, llistes i vault.
- **Backend:** taula `follows`, bloqueig que esborra seguiments, endpoints i errors catalogats, comptadors al perfil públic i progrés real de les fites.
- **Frontend:** `supersede` al motor de la cua, conjunt de seguits persistent, `FollowButton`, targeta ràpida a tots els `UserName` i llistes de seguidors i seguits.
- **Verificació visual** a la web amb l'entorn E2E ([[proves-e2e]]) i l'inici de sessió de prova: seguir, comptador i confirmació en deixar de seguir.

## Errors trobats

- [[2026-12-09-tg-62-segon-toc-al-mateix-tick-envia-dues-peticions]]
- [[2026-12-09-tg-62-ci-ruff-i-tsc-diferents-del-local]]
- [[2026-12-09-tg-62-sonar-s5863-comparar-dues-crides-a-la-mateixa-expressio]]
- [[2026-12-10-tg-62-stryker-69-per-cent-a-follow-button]]
- [[2026-12-10-tg-62-espia-de-settimeout-sense-restaurar-trenca-stryker]]

## Pendent

- Prova manual sense connexió (web i Android), i del focus de la targeta ràpida en dispositiu.
- Revisió d'una persona que no sigui l'autora i fusió de l'stack.
