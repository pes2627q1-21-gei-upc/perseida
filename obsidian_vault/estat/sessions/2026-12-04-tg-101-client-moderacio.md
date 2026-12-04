---
titol: "Sessió 2026-12-04: client del backend per a la moderació (TG-101)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-101"]
font: "US TG-101 (#514); branca feature/TG-101-moderation-client, commits 86ad4b5f a 2020384d"
etiquetes: [sessio, moderacio, backend]
---

# Sessió 2026-12-04 · Client del backend per a la moderació

## Objectiu

Client del backend per avaluar textos i imatges amb [[moderation]] (tasca 5 de 7 de TG-101). Continua [[2026-12-04-tg-101-compose-i-mesura]].

## Què s'ha fet

- Port `ContentEvaluator`, client HTTP, configuració i codis d'error, amb TDD (`86ad4b5f` a `bf424f51`).
- Filtre de `run_mutmut_diff.py` per a fitxers sense funcions (`099d885f`, `863bad09`).
- Correccions de la review: configuració (`fc671f61`, `bd5cc70f`, `2020384d`) i tests de redirecció (`0f88c27c`).
- Local: 3080 tests (unitaris, arquitectura i integració del client), cobertura del codi nou 100 % (`diff-cover`), `ruff`, format, `mypy` i `lint-imports`. No s'han executat la resta de tests d'integració ni mesurat la cobertura global.
- Prova manual contra el contenidor local; dades a [[moderation]].

## Decisions preses

Cap ADR nova; es manté [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]. Aprovat per la persona responsable: només client i port (sense xat ni `main.py`), termini total de 10 s sense validar, una petició cada vegada, sense reintents ni cache, i rebuig en carregar de la configuració que no es pot cridar.

## Canvis al vault

- [[moderation]], [[api]], [[testing]]
- [[2026-12-04-tg-101-substitut-solt-sense-error-del-port]]
- [[2026-12-04-tg-101-mutmut-amb-fitxers-sense-funcions]]
- [[2026-12-04-tg-101-configuracio-que-no-es-pot-cridar]]
- [[2026-12-04-tg-101-test-de-redireccions-que-no-comprovava-res]]
- [[2026-12-04-tg-101-sonar-pr-apilada]]: pila rebasada sobre `develop`; pendent de comprovar-ho a SonarQube Cloud.

## Pendent / següents passos

- [ ] PR de la tasca 5/7, apilada sobre la de la 4/7.
- [ ] TG-81: connectar el client (una sola instància) i decidir els reintents.
- [ ] Missatges ca/es/en dels dos codis d'error.
- [ ] Validar el termini de 10 s.

## US de Taiga

- TG-101
