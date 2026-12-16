---
titol: "Sessió TG-968: text dels botons centrat"
tipus: sessio
estat: vigent
data: "2026-12-16"
us: ["TG-968"]
font: "Issue TG-968 de Taiga i pla aprovat a la sessió"
etiquetes: [sessio, frontend, bugfix]
---

# Sessió 2026-12-16 · Text dels botons centrat (TG-968)

## Objectiu

El text dels botons queda centrat també quan ocupa més d'una línia.

## Canvi

`textAlign: 'center'` en sis components. Detall a [[2026-12-16-tg-968-text-de-boto-a-l-esquerra]].

## Verificació

- Sis tests de regressió en vermell (`test:` 2588dd6e) abans del `fix:` (7e48643e).
- `tsc --noEmit` i ESLint dels fitxers canviats, nets.
- La suite sencera amb el codi corregit es deixa a la CI.

## Pendent

- Comprovació visual al web estret i al mòbil, en els tres idiomes.
- PR i CI.

## Fora de l'abast

Les files de llista, camps i enllaços continuen alineats a l'esquerra.
