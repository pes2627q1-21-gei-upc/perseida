---
titol: "Sessió 2026-12-03: imatge Docker del servei de moderació (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-101"]
font: "US TG-101 (#512); branca feature/TG-101-moderation-imatge"
etiquetes: [sessio, moderacio, docker, ci]
---

# Sessió 2026-12-03 · Imatge Docker del servei de moderació

## Objectiu

Fer la imatge Docker de `moderation` (tasca 3 de 7 de TG-101). Continua [[2026-12-03-tg-101-inferencia-moderacio]].

## Què s'ha fet

- Test de la imatge: `888d4f69` i, després de la review, `8fef030c` ([[2026-12-03-tg-101-test-imatge-amb-falsos-verds]]).
- Imatge amb `llama-server` compilat i pesos verificats: `d577a7a0`.
- Job de CI que construeix i prova la imatge sense pesos: `93a52533`.
- Documentació de construcció, versions i llicències: `12a8a775`.
- Verificat en local: prova `--full` de la imatge en verd. Després del rebase: `ruff`, `mypy`, 375 tests de `moderation` (97 % de cobertura), 44 tests d'arquitectura del backend i skills sincronitzades.
- No hi va haver vermells inesperats.

Les mesures locals de la imatge són a [[moderation]].

## Decisions preses

Aprovades per la persona; cap ADR nova ni canvi d'estat de [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].

- Els pesos van dins la imatge.
- La CI només construeix l'etapa `runtime`.
- El job `moderation-image` és a `sonar.needs`.
- Base única `python:3.14.9-slim`, fixada per digest.
- `llama.cpp` es compila a la imatge.
- Paquets apt sense versió fixada.
- La baixada dels pesos fa els reintents amb un bucle al `Dockerfile`.

## Canvis al vault

- [[moderation]]
- [[qualitat]]
- [[pr-apilades-amb-gh-stack]]
- [[2026-12-03-tg-101-test-imatge-amb-falsos-verds]]

## Pendent / següents passos

- [ ] Obrir la PR i veure la primera execució del job `moderation-image` a la CI.
- [ ] Tasca 4/7: Compose, CD, healthcheck i mesura a la VM.
- [ ] Tasca 5/7: client del backend asíncron segons [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] i límit de la cua de peticions.
- [ ] [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] encara diu que la llicència de Falconsai no s'ha verificat; a la fitxa del model hi consta apache-2.0 declarada.
- [ ] Abans de publicar la imatge (no decidit si es publicarà): avisos de llicència de les biblioteques incloses a llama.cpp i procedència dels models base.

## US de Taiga

- TG-101
