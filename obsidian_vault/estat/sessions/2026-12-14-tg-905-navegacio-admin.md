---
titol: "Sessió 2026-12-14 · TG-905 navegació del panell d'admin"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-905"]
font: "US #905 de Taiga, tasques #914 i #915"
etiquetes: [sessio, frontend, panell]
---

# Sessió 2026-12-14 · TG-905 navegació del panell d'admin

## Objectiu

Botó per tornar enrere a les seccions, sortida discreta i selector d'idioma només a l'inici del panell.

## Què s'ha fet

- TG-914: botó només amb fletxa a la barra del panell; es treu el de Supervisió.
- TG-915: sortida només amb icona a baix a la dreta i selector d'idioma, només a `/panel`.
- Comprovat al navegador a 360 px i 1280 px amb l'API simulada.

## Decisions preses

Cap ADR. El botó de tornar va a la capçalera, només amb la fletxa (demanat per la Raquel després de provar-ho).

## Canvis al vault

- [[frontend]]
- [[2026-12-14-tg-905-import-de-text-al-test]]

## Pendent / següents passos

- [ ] PR cap a `develop`, review d'una altra persona i fusió.

## US de Taiga

- TG-905
