---
titol: "TG-81: domini dels estats de moderació (1/8)"
tipus: sessio
estat: vigent
data: "2026-12-05"
us: ["TG-81"]
font: "US TG-81, tasca #707; branca feature/TG-81-moderation-domain"
etiquetes: [sessio, moderacio]
---

# Sessió 05/12/2026 · TG-81, domini de la moderació (1/8)

## Objectiu

Veredicte `allow`/`flagged`, port `MessageModerator` i estats de moderació dels xats i les publicacions, amb TDD.

## Què s'ha fet

- `Verdict` i `ModerationStatus` a `domain/shared`; el port retorna `Verdict` i desapareix `ModerationResult`.
- Estats als missatges dels dos xats; estat, versió i revisió pendent a les publicacions.
- Review d'arquitectura: afegit l'invariant de `Post` i documentat l'error del port.

## Decisions preses

Preses per la persona responsable, dins de [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]:

- Sense estat `rejected`; per defecte `pending`.
- El xat de les sortides també es modera.
- L'edició d'una publicació aprovada és una revisió pendent amb versió, que una edició nova substitueix.
- Els camps de moderació queden exclosos de la serialització.

## Canvis al vault

- [[model-de-domini]] i [[moderation]].
- Dos errors a `estat/errors/`.

## Pendent / següents passos

- [ ] Persistència (2/8): escriure l'estat explícitament, valor per defecte `pending` a la BD i només les files existents a `approved`.
- [ ] Veredicte condicionat a la versió dins del mateix `UPDATE` (3/8 i 4/8).
- [ ] Filtrar també denúncies, outbox, push i comptadors (5/8).
- [ ] TG-66 (PR #238) toca `Post`: qui fusioni segon ha de fer que `submit_edit` actualitzi `updated_at`.
- [ ] Qui fa la cua de revisió humana; sense ella la moderació no s'activa a producció.

## US de Taiga

- TG-81
