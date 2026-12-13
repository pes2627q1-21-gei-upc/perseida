---
titol: "TG-812: ADR-0049, vault i política de privacitat (5/5)"
tipus: sessio
estat: vigent
data: "2026-12-12"
us: ["TG-812"]
font: "US TG-812, tasca #848; branca feature/TG-812-moderation-review-docs, apilada sobre feature/TG-812-moderation-review-panel"
etiquetes: [sessio, moderacio, adr, vault, privacitat]
---

# Sessió 12/12/2026 · TG-812, ADR-0049, vault i política de privacitat (5/5)

## Objectiu

Tancar la tasca 5/5 (#848) de [[TG-812]] sobre `feature/TG-812-moderation-review-docs` (apilada sobre `feature/TG-812-moderation-review-panel`): redactar l'ADR-0049, actualitzar les notes d'arquitectura del vault, explicitar a `privacy.html` que el personal moderador pot llegir els missatges directes marcats (criteri 9) i verificar la DoD (criteri 10).

## Què s'ha fet

- **Taiga:** mogut `#847` a `Ready for test` i `#848` a `In progress`.
- **ADR-0049:** creada [[0049-revisio-humana-de-moderacio-i-estat-rebutjat]] (`estat: proposada`) i enllaçada a [[00-index|00-index.md]]. Recull: estat `rejected` i rebuig definitiu (`409 POST_REJECTED`), `moderation_review` sense FK al contingut i amb `flagged_at` explícit sense default, filtratge i `409 MODERATION_REVIEW_CONFLICT` de revisions obsoletes, accés de moderadors a missatges directes marcats (H2), absència de termini màxim de revisió, i exclusió d'imatges/stories de 24 h.
- **Arquitectura del vault:** actualitzades [[model-de-domini]], [[api]], [[moderation]], [[frontend]] i [[visio-general]].
- **Política de privacitat:** actualitzat `infra/nginx-proxy-manager/public/privacy.html` en català, castellà i anglès (data 12 de desembre de 2026) per explicitar que el contingut marcat pel model (inclosos els xats directes) el pot llegir i revisar una persona de l'equip amb rol de moderació.
- **Review (`reviewer-arquitectura`):** corregits `200 ResolvedReviewResponse` (en lloc de `204`) a [[api]], eliminat el punt obsolet d'`in_review` sense sortida a [[model-de-domini]], i actualitzat el frontmatter i la tipografia menor.

## Decisions preses

- [[0049-revisio-humana-de-moderacio-i-estat-rebutjat]] (`estat: proposada` fins que s'aprovi la PR).

## Verificació

- `bash infra/scripts/test-public-pages.sh`: **OK: pàgines públiques (/, /privacy i /terms)**.
- `git merge-tree --write-tree origin/develop HEAD`: **CLEAN** (0 conflictes).
- `reviewer-arquitectura`: troballes alta, mitjana i baixes corregides abans del commit.

## Canvis al vault

- [[0049-revisio-humana-de-moderacio-i-estat-rebutjat]] (nova)
- [[00-index]]
- [[model-de-domini]]
- [[api]]
- [[moderation]]
- [[frontend]]
- [[visio-general]]
- Aquesta nota de sessió.

## Pendent / següents passos

- [ ] Push de `feature/TG-812-moderation-review-docs`, obertura en borrador de la PR amb base `feature/TG-812-moderation-review-panel` i afegir-la a l'stack amb `gh stack link --base develop 274 275 278 300 301 302 <PR-5/5>`.
- [ ] Review d'una altra persona, CI verda i fusió de tota la pila a `develop`.
- [ ] Tancar les subtasques `#844`–`#848` i passar TG-812 a `Done` a Taiga un cop fusionada.
- [ ] Producció manté `MODERATION_ENABLED=false` fins a l'activació explícita.

## US de Taiga

- TG-812 (tasca #848)
