---
titol: "Sessió 2026-12-02: implementació de TG-54 (asteroides propers amb CAD i Sentry)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-54", "TG-71"]
font: "Taiga: US TG-54 (tasques #806-#811); decisions de Manel (02/12/2026); proves de les API CAD i Sentry de JPL (02/12/2026); codi a backend/app/*/asteroids/; review de Raquel a la PR #205 (02/12/2026)"
etiquetes: [sessio, sprint-3, asteroides, jpl]
---

# Sessió 2026-12-02 · TG-54 (asteroides propers)

## Objectiu

Implementar TG-54, especificada el mateix matí, mentre la PR de TG-71 (#204) era en revisió. Oriol la va fusionar a les 10:50 (squash `5ddf351b`).

## Què s'ha fet

Branca `feature/TG-54-asteroides-propers`, amb TDD estricte:

- **Domini:** `CloseApproach`, `ImpactRisk`, `AsteroidApproach`, `AsteroidDetail` i `with_risks`, i els ports `CloseApproachSource` i `ImpactRiskSource` (`app/domain/asteroids/`).
- **Client:** `JplClient` per a CAD i Sentry, amb un temps màxim total de 10 s i les files il·legibles descartades. El 400 `invalid designation` es tradueix a `ASTEROID_NOT_FOUND`.
- **Service:** `AsteroidService` amb cache (CAD 6 h, Sentry 24 h), última resposta bona de 7 dies, lock i Sentry opcional.
- **API:** `GET /api/asteroids/close-approaches` i `GET /api/asteroids/{designation}`, públics, amb l'OpenAPI i els tipus regenerats i els textos ca/es/en dels dos codis nous.
- **Tests:** unitaris, integració amb Redis real, contracte (schemathesis) amb JPL simulat i fixtures amb respostes reals de JPL.
- **Vault:** [[0039-fonts-d-asteroides-propers-cad-i-sentry]], [[serveis-externs#Asteroides propers (TG-54)]], [[api#Asteroides propers (TG-54)]], [[model-de-domini#Asteroides propers (implementat al backend)]], [[redis]] i [[visio-general]]. També `.env.example`.

## Decisions preses

- [[0039-fonts-d-asteroides-propers-cad-i-sentry]]: CAD i Sentry, no NeoWs. Endpoints propis i públics.
- Manel ha validat les propostes de la US: endpoint de detall (10 anys, 0,2 ua), 7 dies d'última resposta bona, codis `ASTEROID_NOT_FOUND` i `ASTEROID_DATA_UNAVAILABLE`, i Sentry caigut sense còpia → `impact_risk: null`.
- La designació té un màxim de 64 caràcters, perquè no s'enviï res més llarg a JPL.

## Canvis al vault

- ADR nova [[0039-fonts-d-asteroides-propers-cad-i-sentry]] i enllaç a l'índex.
- [[serveis-externs]], [[api]], [[model-de-domini]], [[redis]] i [[visio-general]] (NeoWs → JPL).
- Error [[2026-12-02-tg-54-recompte-esperat-mal-calculat]].

## Review de la PR #205

Raquel va demanar canvis (02/12/2026). Manel va triar les opcions i es van aplicar amb TDD:

- **[ALTA] JPL caigut posava les peticions en fila darrere el lock:** marca `cache:asteroids:unavailable:<cad|sentry>` de 15 min, comprovada abans i després d'agafar el lock, i un lock per font en lloc d'un de sol ([[0039-fonts-d-asteroides-propers-cad-i-sentry]], [[redis]]).
- **[MITJANA] El 429 documentat no existia:** zona pròpia `asteroids_per_ip` a `http_top.conf` i bloc `/api/asteroids` a `rate-limit.conf`, amb el mateix límit que els esdeveniments; `test-rate-limit.sh` ho comprova ([[nginx-proxy-manager]]). En desplegar-ho cal tornar a enganxar `rate-limit.conf` a l'Advanced d'NPM, després del CD.
- **Pregunta sobre la designació:** CAD accepta ` 2024 YR4` amb un espai al davant però Sentry no el troba, i el risc sortia `null`. El detall fa servir ara la designació que retorna CAD.

Segona review de Raquel (02/12/2026, sobre `951528da`):

- **[ALTA] Una sola petició deixava el detall caigut 15 min per a tothom:** CAD respon 400 amb missatges diferents (`invalid character in designation` per a `*`, `specified object was not found` per a `P/2019`) i només `invalid designation` era un 404; la resta posava la marca `asteroids:unavailable:cad`. Ara qualsevol 400 d'una consulta amb `des` és `ASTEROID_NOT_FOUND`, i un 400 de la llista continua sent `ASTEROID_DATA_UNAVAILABLE`. Test de regressió amb els dos missatges reals ([[0039-fonts-d-asteroides-propers-cad-i-sentry]], [[serveis-externs]]).
- **Validar els caràcters de la designació al router (opcional):** no s'ha fet. Les designacions reals porten espais, `/`, `-` i parèntesis (`P/2019 LD2`, `1P/Halley`), i amb el canvi anterior una designació estranya ja és un 404 sense marca.

## Pendent / següents passos

- [x] Obrir la PR de TG-54 cap a `develop` i demanar-ne la revisió (#205).
- [ ] Després de fusionar i desplegar: tornar a enganxar `rate-limit.conf` a l'Advanced d'NPM.
- [ ] Que l'equip decideixi la proposta de lliçó per a `testing-tdd` (valors esperats amb el càlcul escrit).
- [ ] Issue: el redondeig de la puntuació de TG-71 falla en 2 de 90.900 empats exactes de 0,5 (observació d'Oriol a la #204).

## US de Taiga

- TG-54
