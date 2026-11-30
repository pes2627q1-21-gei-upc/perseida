---
titol: "Sessió 2026-11-30: pantalla de zones d'observació recomanades (TG-72)"
tipus: sessio
estat: vigent
data: "2026-11-30"
us: ["TG-72"]
font: "Taiga TG-72 (subtasques #694 a #699 i #704); contracte provisional enviat a Manel per TG-71; codi a frontend/src/features/zones"
etiquetes: [sessio, frontend, zones]
---

# Sessió 2026-11-30 · Zones d'observació recomanades (TG-72)

## Objectiu

Una pantalla per esdeveniment que mostra les zones d'observació recomanades a prop de la ubicació del dispositiu, amb la puntuació i les condicions del cel, contra un contracte provisional de TG-71 (l'endpoint no existeix encara).

## Què s'ha fet

Tres PR apilades, cada una amb `test:` en vermell abans del `feat:` (ADR-0028):

- **PR 1, `feature/TG-72-zones-api`:** client `fetchRecommendedZones` i hook `useRecommendedZones`. L'endpoint passa a privat (`authHeaders`) en una segona volta, amb el test en vermell abans.
- **PR 2, `feature/TG-72-zones-ruta`:** `LocationMessage`, `LocationGate` i `useGoBack` compartits amb els punts de trobada, ruta oculta `zones/[eventId]`, `ZonesScreen` amb la ubicació del dispositiu, claus `zones.*` en ca/es/en i test directe de `LocationMessage`.
- **PR 3, `feature/TG-72-zones-llistat`:** `ZoneRow`, `ZoneList` amb els estats de càrrega, buit, error i xarxa, botó «Zones per observar» a `EventSheet` i `map.tsx`.
- **Vault:** [[frontend#Zones d'observació recomanades (TG-72)]].

## Decisions preses

Cap ADR nova.

- **Tipus a mà del contracte provisional, no a `schema.d.ts`** (decisió de Raquel, 30/11/2026): la CI regenera `schema.d.ts` i en fa `git diff`, i `openapi.json` ha de coincidir amb el backend. L'opció d'editar el fitxer generat es va descartar.
- **Endpoint privat** (Raquel, 30/11/2026), com `meeting-points`; Manel ho ha confirmat.
- **Contracte de TG-71 confirmat per Manel (30/11/2026):** el paràmetre `at` (inici de l'esdeveniment, entre ara i ara + 15 dies) canvia el client, el hook i la pantalla. Un esdeveniment ja començat o fora de la llista del mapa no envia `at`; els esdeveniments carregant fan esperar; els més de 15 dies els decideix l'API (Raquel, 30/11/2026).
- **Duplicació amb les pantalles de punts de trobada:** es va deixar primer per a després, però SonarQube va fallar la PR 2 (4,3 %) i la PR 3 (6,0 %). S'extreuen `LocationGate`, `useGoBack` i `StatefulGlassList`, amb els tests en vermell abans (Raquel, 30/11/2026). El que queda va a la tasca #706. Errors registrats a [[2026-11-30-tg-72-duplicacio-de-pantalles-germanes]] i [[2026-11-30-tg-72-tests-en-vermell-que-no-es-podien-executar]].

## Canvis al vault

- `arquitectura/frontend.md`: secció «Zones d'observació recomanades (TG-72)».

## Pendent / següents passos

- [ ] Tasca #704: adaptar el client al contracte real de TG-71 i provar-ho amb l'endpoint real.
- [ ] Obrir les PR, revisió d'una altra persona, CI i Quality Gate de SonarQube Cloud.

## US de Taiga

- TG-72
