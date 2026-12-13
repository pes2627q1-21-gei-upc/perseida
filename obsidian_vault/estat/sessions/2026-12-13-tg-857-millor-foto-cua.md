---
titol: "TG-857: la millor foto després d'un esborrat encuat"
tipus: sessio
estat: vigent
data: "2026-12-13"
us: ["TG-67"]
font: "Issue TG-857"
etiquetes: [sessio, offline, publicacions]
---

# Sessió 13/12/2026 · TG-857, millor foto i cua offline

## Objectiu

Corregir la issue TG-857: esborrar sense connexió la foto destacada no tornava a llegir la millor foto (criteri 4 de TG-67).

## Què s'ha fet

- Test en vermell i correcció de l'executor `post.delete` de `frontend/src/features/posts/outbox.ts`, a la branca `feature/TG-857-best-photo-offline`.
- Error registrat a [[2026-12-13-tg-857-esborrat-encuat-no-refresca-la-millor-foto]].

## Pendent / següents passos

- [ ] Push i PR cap a `develop`.
- [ ] Aprovació d'una altra persona i CI verda.

## US de Taiga

- TG-67 (issue TG-857)
