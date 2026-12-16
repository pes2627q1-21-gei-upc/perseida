---
titol: "Sessió 2026-12-14 · TG-864 preferències de notificació (PR 1)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-864"]
font: "US #864 de Taiga, tasques #875 i #879"
etiquetes: [sessio, backend, notificacions]
---

# Sessió 2026-12-14 · TG-864 preferències de notificació (PR 1)

## Objectiu

Especificar TG-864, dividir-la en tasques i fer la part de servidor dels ajustos.

## Què s'ha fet

- Especificació i nou tasques (#875 a #883) a Taiga; tres PR apilades previstes (ajustos, avisos i pantalla).
- TG-875: quatre interruptors, migració i retirada de la proximitat, amb els tests abans.
- TG-879: no s'envia el push d'un missatge privat a qui el té apagat, amb els tests abans.
- Els tests de `test_e2e_login` fallen en local amb l'entorn de `infra/.env`, també sense els canvis. No s'ha executat `mutmut`.

## Decisions preses

[[0050-interruptors-per-tipus-d-avis-sense-proximitat]].

## Canvis al vault

- ADR-0050, [[model-de-domini]], [[api]], [[postgres]] i [[frontend]].

## Pendent / següents passos

- [ ] PR 1, review d'una altra persona i fusió a `develop`.
- [ ] Avisos (#876 a #878), pantalla (#880 a #882) i tancament (#883).
- [ ] Comentar amb l'equip la retirada de la proximitat de TG-74.

## US de Taiga

- TG-864
