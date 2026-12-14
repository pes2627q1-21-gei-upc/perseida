---
titol: "Sessió TG-916: onboarding d'enginyeria"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-916"]
font: "pla aprovat; AGENTS.md; convencions i guies vigents del vault; Taiga"
etiquetes: [sessio, onboarding, enginyeria]
---

# Sessió 2026-12-14 · Onboarding d'enginyeria

## Objectiu

Preparar la guia d'onboarding, skill i subagent agnòstics, actualitzar la memòria del projecte i obrir la PR de TG-916 cap a `develop`.

## Què s'ha fet

- Auditat les fonts vigents de metodologia, GitFlow, proves, qualitat, seguretat i assistents.
- Creat la guia [[onboarding-enginyeria]], la skill `onboarding-enginyeria` i el subagent homònim.
- Sincronitzats els formats natius dels agents i la còpia de skills de Claude Code.
- Actualitzat l'índex, la convenció d'assistents, els README i les instruccions d'agents.
- Actualitzada la memòria general del projecte a Drive: flux de branques i PR, DoD, CI/Quality Gate, TDD, proves Docker, cobertura, skills/subagent i registre de TG-916 al backlog.

## Decisions preses

Cap decisió tècnica nova. S'han enllaçat les polítiques existents i documentat les ordres Docker locals pendents d'una guia comuna.

## Canvis al vault

- [[onboarding-enginyeria]]
- [[00-index]]
- [[assistents-ia]]

## Pendent / següents passos

- [ ] Revisar i aprovar la [PR #330](https://github.com/pes2627q1-21-gei-upc/perseida/pull/330) i fusionar-la segons GitFlow. La CI i el Quality Gate de SonarCloud ja han passat.

## US de Taiga

- TG-916
- Subtasques de Taiga: TG-917, TG-918, TG-919, TG-920, TG-921 i TG-922.
- La US i les sis subtasques estan a `Ready for test`; la US apareix sense sprint assignat, tot i que les subtasques són a Sprint 3.
