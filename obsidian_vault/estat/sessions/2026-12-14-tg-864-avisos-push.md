---
titol: "Sessió 2026-12-14 · TG-864 avisos push (PR 2)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-864"]
font: "US #864 de Taiga, tasques #876, #877 i #878"
etiquetes: [sessio, backend, notificacions]
---

# Sessió 2026-12-14 · TG-864 avisos push (PR 2)

## Objectiu

Enviar els avisos nous de [[2026-12-14-tg-864-preferencies-de-notificacio|la PR 1]].

## Què s'ha fet

- TG-876: push de seguidor nou, amb els tests abans.
- TG-877: push de vot a una foto, amb els tests abans; la part comuna amb l'anterior és a `SocialPush`.
- TG-878: push de la imatge del dia, amb tasca del planificador i migració `d9a1c3e5f7b2`, amb els tests abans.
- La migració puja, baixa i torna a pujar en una base de proves.
- Els tests de `test_e2e_login` continuen fallant en local. No s'ha executat `mutmut` ni s'ha provat en un Android.

## Decisions preses

[[0051-avisos-socials-i-de-la-imatge-del-dia]].

## Canvis al vault

- ADR-0051, ADR-0050, [[model-de-domini]], [[api]], [[postgres]], [[backend-hexagonal]] i [[serveis-externs]].

## Pendent / següents passos

- [ ] PR 2, apilada sobre la PR 1; review d'una altra persona.
- [ ] App (#880 a #882), també obrir la pantalla en tocar l'avís.
- [ ] Provar els avisos en un Android (#883).

## US de Taiga

- TG-864
