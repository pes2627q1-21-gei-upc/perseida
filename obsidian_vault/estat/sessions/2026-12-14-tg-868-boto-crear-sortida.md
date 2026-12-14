---
titol: "Sessió 2026-12-14: botó de crear sortida (TG-868, subtasca TG-907)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-868", "TG-907", "TG-906"]
font: "Branca feature/TG-868-boto-crear-sortida; commits 1e19fb44, df69ff17, 88aaaa63"
etiquetes: [sessio, frontend, sortides, estetica, accessibilitat]
---

# Sessió 2026-12-14 · Botó de crear sortida (TG-868)

## Objectiu

Fer visible i gran el botó «Crea una sortida» de l'estat buit de la llista de sortides, amb icona `+` i sota el missatge buit.

## Què s'ha fet

- Botó «Crea una sortida» al panell del missatge buit de `OutingsStatus` (TG-906).
- Botó gran (`GelButton` amb `large`), amb icona `Plus` i alçada `touch.large` = 64; el text usa `typography.title` (20). Nou token `touch.large` a `frontend/src/shared/theme/layout.ts`.
- Documentació de tokens a `.agents/skills/estetica-frutiger-cosmo/references/tokens.md` (sincronitzada a `.claude/skills/`).

## Commits

| Commit | Prefix | Contingut |
|---|---|---|
| `1e19fb44` | TG-906 `test(frontend)` | Test en vermell: el botó de crear sortida és al panell del missatge buit. |
| `df69ff17` | TG-907 `test(frontend)` | Test en vermell: el botó de crear sortida porta la icona `+`. |
| `88aaaa63` | TG-907 `feat(frontend)` | Implementació: botó gran, amb icona `+` i sota el missatge buit. |

Traçabilitat: el commit `88aaaa63` porta el prefix TG-907, però també implementa TG-906 (el botó dins el panell del missatge buit). La subtasca TG-906 no té commit propi de `feat`.

## Decisions preses

- **Excepció de contrast del reflex del gel (acceptada per l'autora de la PR).** El `GelButton` amb `large` supera la regla d'alfa ≤ 0,14 a la zona del text de la guia de tokens. Números **aproximats, no mesurats al dispositiu**: reflex fins a alfa ≈ 0,24 i contrast ≈ 3,6:1 sobre `#096AA3` als temes `dia`, `posta` i `nit`. El text és de 20 pt en negreta (text gran, llindar 3:1). L'excepció és només per al botó gran. Detall a [[frontend]] (secció «Sortides: botó de crear i estat buit (TG-868)»). No s'ha creat cap ADR nou: és una excepció acotada a un component, no una decisió d'arquitectura.
- **Valors visuals:** `touch.large` = 64; text `gel.text` (`#FFFFFF`) sobre el cos del gel; `typography.title` (20) per al text; `spacing.md` (16) entre el missatge i el botó; icona `Plus` a `iconSizes.md` (24). Vegeu la guia de tokens (`.agents/skills/estetica-frutiger-cosmo/references/tokens.md`).

## Canvis al vault

- [[frontend]]: nova secció «Sortides: botó de crear i estat buit (TG-868)» i les US TG-868, TG-906 i TG-907 a `us`.
- `.agents/skills/estetica-frutiger-cosmo/references/tokens.md`: fila `touch.large` i nota d'excepció a «Regla de contrast del gel».

## Pendent / següents passos

- [ ] Revisió humana del contrast al dispositiu als quatre temes, sobre el fons real del vidre. Si no arriba a 3:1, reduir el reflex només del botó gran.
- [ ] Mutation testing (`testing-mutation`) sobre les línies canviades del frontend, si cal.
- [ ] Obrir la PR cap a `develop`, amb CI verda i aprovació d'una persona que no sigui l'autora.
- [ ] Revisar les subtasques de TG-868 a Taiga (TG-906 i TG-907) i tancar-les quan la PR s'integri.

## Canvi posterior: botó rodó (mateix dia)

L'autora de la PR, després de provar-ho al web, va demanar un altre disseny per a l'estat buit: invitació «Crea la teva primera sortida» i un botó rodó gran amb `+`. Substitueix el botó allargat i **deixa sense efecte** el `GelButton` amb `large` i l'excepció de contrast descrits més amunt (tots dos eliminats). Detall a [[frontend]], secció «Sortides: botó de crear i estat buit (TG-868)».

També a petició seva, amb sortides el botó del peu passa a ser una barra al capdamunt de la llista (`NewOutingBar`).

## Canvi posterior: review de la PR 328

La review va detectar que `useVisit` esborrava el formulari en tornar-hi des d'una altra pantalla (l'avís de pendents o un recordatori). Ara qui obre el formulari hi passa `openedAt` i només llavors es reinicia; `useVisit` s'ha eliminat. Detall a [[2026-12-14-tg-868-formulari-conserva-dades]].
