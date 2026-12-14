---
titol: "TG-866: el tancament apareixia abans del títol en l'ordre de focus"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Review de la PR #312 a GitHub (2026-12-14)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.subscription.test.tsx::TG-866 keeps the header fixed while the warning and details scroll on a short wide panel"
commit: "c03dca884, ee8b0bd97"
llico: skill
etiquetes: [error-testing, frontend, esdeveniments, accessibilitat]
---

# TG-866: el tancament apareixia abans del títol en l'ordre de focus

## Símptoma

En obrir el panell lateral, el títol rebia el focus programàtic, però el botó de tancar apareixia abans del títol en l'ordre dels elements, en comptes de seguir la capçalera visual.

## Causa

El botó de tancar estava en una fila separada abans del `ScrollView`, mentre que el títol i l'estrella eren dins del `ScrollView`; per això l'ordre de focus del teclat no coincidia amb l'ordre visual.

## Correcció

Es va moure el tancament després de l'encapçalament i l'estrella.

## Test de regressió

`EventSheet.subscription.test.tsx` comprova que el panell envia l'esdeveniment de focus al títol i que l'ordre dels botons és estrella i tancament.

## Lliçó

Quan un panell mou el focus al títol en obrir-se, comprova també que els controls següents segueixen l'ordre visual. Vegeu `.agents/skills/frontend-component/SKILL.md`.
