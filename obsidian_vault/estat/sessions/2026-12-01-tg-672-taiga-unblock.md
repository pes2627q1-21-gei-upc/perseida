---
titol: "Sessió 2026-12-01: el desbloqueig de Taiga no desbloquejava tasques (TG-672)"
tipus: sessio
estat: vigent
data: "2026-12-01"
us: ["TG-672"]
font: "Issue TG-672; historial de la tasca #454 a Taiga; .github/scripts/taiga_unblock.py; .github/workflows/taiga-unblock.yml"
etiquetes: [sessio, ci, taiga]
---

# Sessió 2026-12-01 · El desbloqueig de Taiga no desbloquejava tasques

## Objectiu

Reproduir per què el workflow `taiga-unblock` no desbloquejava les tasques, corregir-lo i verificar-ho amb dades reals.

## Què s'ha fet

- **Reproducció:** la tasca #454 (nota `Bloquejada per #77`) va estar bloquejada del 30/10 a l'1/12, quan la va desmarcar una persona, tot i que #77 era Done des del 26/11. Nou tasques més (#400 a #412) tenien tots els bloquejadors tancats i seguien bloquejades.
- **Causa:** `parse_blockers` només reconeixia la nota exacta `Bloquejada per: #N`; la resta de notes (sense dos punts, amb «només», en prosa) es tractaven com a bloqueig manual. Les tasques no tenien res de particular. Detall a [[2026-12-01-tg-672-desbloqueig-nomes-amb-el-format-exacte]].
- **Correcció:** parser tolerant (prefix sense distingir majúscules, amb o sense `:` i amb «només»; tots els `#N` han d'estar tancats) i el script carrega també les issues, que poden bloquejar i ser bloquejades (les refs són úniques entre US, tasques i issues: 695 de 695).
- No s'han reescrit les notes existents a Taiga: el parser nou ja les entén tal com són.

## Decisions preses

Cap ADR nova. La convenció de la nota de bloqueig queda escrita a [[definition-of-done]]. Decidit amb la persona: parser tolerant, documentació al vault i als README d'infra, i issues com a elements bloquejadors i bloquejats.

## Canvis al vault

- [[definition-of-done]]: secció «Bloquejos a Taiga».

## Pendent / següents passos

- [ ] PR cap a `develop`, aprovada per una persona que no sigui l'autora.
- [ ] Comprovar al log del workflow, ja a `main`, que desbloqueja les tasques amb bloquejadors tancats.
- [ ] Tancar TG-672 a Taiga.

## US de Taiga

- TG-672
