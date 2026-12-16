---
titol: "TG-66: quarta passada de review"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-66", "TG-793"]
font: "reviews de saimonSaysClapYourHands a les PR #239, #240, #248, #249, #271 i #272 (09/12/2026)"
etiquetes: [sessio, offline, review]
---

# Sessió 2026-12-09 · TG-66: quarta passada de review

## Objectiu

Atendre els comentaris oberts de la pila i propagar-los de la 2a a la 5b.

## Què s'ha fet

- #239: l'esborrat de `clearSession` no s'espera més de 3 s. Els errors que s'empassen a propòsit deixen un log amb codi estable (`logOfflineError`). Test del `wipeMarker` natiu.
- #240: el motor abandona el `drain` i cancel·la el reintent en esborrar les dades (`onOfflineWipe`). Els errors del `drain` es registren. Decisió: una operació `failed` no bloqueja les següents. Tres notes d'error noves.
- #248: `client_id` també al formulari amb foto. El `drain` encuat de `sendOrQueue` es registra. Hashes de les notes d'error corregits.
- #249: el socket es reté mentre hi ha missatges de xat a la cua (`useQueuedChatSocket`, [[0046-xat-a-la-cua-persistent-del-client|ADR-0046]], decisió 13, confirmada per la persona).
- #271: `evictRestored` treu de memòria el que s'ha restaurat d'una altra persona abans de persistir.
- #272: la prova en dispositiu (Android en mode avió i web sense xarxa) ha anat bé, segons la persona.
- La pila s'ha propagat amb fusions, sense reescriure res.

## Pendent

- Descripcions de les PR #240, #249 i #250 (plantilla, checklists, historial reconstruït).
- Excepcions TDD de `47d5f5fe`, `f9ef30e5` i `daea3161`, a confirmar per la persona responsable.
- Contrast del bàner i del toast sobre el vidre (WCAG 2.2 AA), no mesurat.
