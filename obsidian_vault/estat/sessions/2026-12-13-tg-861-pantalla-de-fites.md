---
titol: "Sessió 2026-12-13: pantalla de Fites (TG-861, tasques #870-#874)"
tipus: sessio
estat: vigent
data: "2026-12-13"
us: ["TG-861"]
font: "Taiga: TG-861 i tasques #870-#874; comentari a TG-862; decisions de Raquel (13/12/2026)"
etiquetes: [sessio, frontend, fites, accessibilitat, i18n]
---

# Sessió 2026-12-13 · Pantalla de Fites (TG-861)

## Què s'ha fet

- La pestanya Fites mostra `AchievementsScreen` (accés al quiz, propers assoliments i insígnies) en lloc de «Pròximament».
- Les insígnies passen a una llista per categoria; les bloquejades mostren nom, descripció i progrés.
- El perfil ja no mostra el progrés; només les insígnies aconseguides. S'ha esborrat `ComingSoonTab` i les claus `comingSoon.*`.

## Decisions preses (Raquel)

- Llista agrupada per categoria en lloc de quadrícula.
- Les bloquejades mostren el nom.
- La pestanya Fites només mostra les insígnies aconseguides; «Veure més» obre la vista de les bloquejades (`/locked-achievements`).

## Pendent

- [ ] Prova manual al mòbil i a la web (aspecte als quatre temes, lletra gran, lector de pantalla).
- [ ] Push, PR i review.
- [ ] TG-863 apilada damunt d'aquesta branca.
- TG-862 (xavipf2003): `current` real i registre de l'activitat que falta.

## Canvis al vault

- [[frontend]]: navegació i seccions de fites.
