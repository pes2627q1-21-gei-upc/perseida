---
titol: "Fonts dels asteroides propers: CAD i Sentry de JPL"
tipus: adr
estat: acceptada
data: "2026-12-02"
us: ["TG-54"]
font: "Taiga: US TG-54 (criteris d'acceptació); decisions de Manel (02/12/2026); proves de les API CAD i Sentry de JPL (02/12/2026); review de Raquel a la PR #205 (02/12/2026)"
etiquetes: [adr, integracions, asteroides, jpl, redis]
---

# ADR-0039 · Fonts dels asteroides propers: CAD i Sentry de JPL

## Context

TG-54 vol mostrar els asteroides que passaran a prop de la Terra i el seu risc d'impacte. La [[not-list]] ho tenia al bloc MAYBE («NASA/CNEOS») i [[serveis-externs]] citava NeoWs, però cap font no estava fixada.

Comprovat el 02/12/2026:

- **CAD** (Close Approach Data, `ssd-api.jpl.nasa.gov/cad.api`) no demana clau. Retorna les aproximacions d'un període i d'una distància màxima en una crida (`fields` + `data`, valors com a text): designació, data, distància nominal, mínima i màxima (ua), velocitat relativa i magnitud absoluta. Amb `des=` retorna les d'un sol objecte. Una designació que no troba respon 400 amb un missatge que varia (`invalid designation`, `invalid character in designation`, `specified object was not found`).
- **Sentry** (`ssd-api.jpl.nasa.gov/sentry.api`) no demana clau. Retorna en una crida tots els objectes amb probabilitat d'impacte no nul·la (unes 2.300 files): probabilitat, escales de Palerm i Torí, nombre d'impactes possibles, anys i diàmetre.
- **NeoWs** (`api.nasa.gov/neo`) fa servir la `NASA_API_KEY` de l'APOD, però no dona el risc de Sentry i el seu feed es limita a 7 dies per petició.

## Decisió

1. **CAD per a les aproximacions i Sentry per al risc**, sota demanda i amb cache a [[redis]] ([[0005-redis-nomes-com-a-cache-lazy]]); no es desa res a PostgreSQL. Un sol client, `JplClient` (`app/infrastructure/asteroids/`), implementa els dos ports (`CloseApproachSource`, `ImpactRiskSource`). URL configurable (`JPL_API_URL`, només https); sense secret.
2. **Endpoints propis i públics**, no una categoria nova d'esdeveniment: `GET /api/asteroids/close-approaches` (per defecte 30 dies i 0,05 ua; màxim 60 dies i 0,2 ua) i `GET /api/asteroids/{designation}` (aproximacions dels propers 10 anys a 0,2 ua o menys). Contracte a [[api#Asteroides propers (TG-54)]].
3. **«Trajectòria» = dades de l'aproximació** (data, distància amb la incertesa, velocitat i magnitud), sense elements orbitals.
4. **Cache:** CAD 6 h i Sentry 24 h (Sentry s'actualitza com a molt un cop al dia). L'última resposta bona de cada clau es guarda 7 dies i se serveix si JPL falla; sense cap còpia, 503 `ASTEROID_DATA_UNAVAILABLE` ([[0018-errors-rfc-9457-amb-codis-estables]]). Les peticions concurrents amb la cache buida esperen una sola crida a cada font: un lock per a CAD i un altre per a Sentry, creats al `lifespan` ([[0003-un-sol-proces-fastapi]]), perquè una crida lenta a CAD no aturi Sentry. Quan una font falla es desa la marca `cache:asteroids:unavailable:<cad|sentry>` 15 minuts; mentre hi és, aquella font no es torna a cridar i es respon amb la còpia o amb el 503 sense agafar el lock, com Open-Meteo i l'APOD (review de Raquel a la PR #205). Un 404 no posa la marca.
5. **Sentry és opcional:** si falla i no n'hi ha cap còpia, la llista es respon igualment amb `impact_risk: null` i un avís al log. Les aproximacions continuen sent útils.
6. **Robustesa:** timeouts de 3 s (connexió) i 10 s per a tota la crida (`asyncio.timeout`), sense reintents, com a [[0037-fonts-de-meteorologia-i-contaminacio-luminica|ADR-0037]]. Una fila que no es pot llegir es descarta amb un avís, sense fer caure la resposta. Qualsevol 400 d'una consulta amb `des` és un 404 `ASTEROID_NOT_FOUND`, sigui quin sigui el missatge: la resta de paràmetres els posa Perseida, i així una designació estranya no marca CAD com a caigut per a tothom (segona review de Raquel a la PR #205). Qualsevol altra fallada, un 400 de la llista inclòs, és `ASTEROID_DATA_UNAVAILABLE`.
7. **Límit de peticions al proxy:** `/api/asteroids` té el mateix límit que els esdeveniments (600 per minut, ràfega de 100) en una zona pròpia, `asteroids_per_ip`, perquè el detall crida JPL per a cada designació nova i un 404 no es desa ([[nginx-proxy-manager#Límit de peticions (TG-351)]]; review de Raquel a la PR #205).

## Alternatives descartades

- **NeoWs:** no té el risc de Sentry, i per cobrir 30 dies calen 5 crides.
- **Integrar-los com a esdeveniments (`EventCategory.asteroid`):** toca l'agenda, el mapa, les subscripcions i les notificacions per a una US de backend; es pot fer més endavant a sobre d'aquests endpoints.
- **Elements orbitals (SBDB API) per dibuixar l'òrbita:** una tercera API per a una pantalla que encara no existeix.

## Conseqüències

- Les dates de CAD són en TDB, no en UTC; la diferència (uns 69 s) no es veu amb la resolució de minuts.
- Un objecte de Sentry es relaciona amb CAD per la designació (`des`). El detall fa servir la que retorna CAD, no la demanada: CAD accepta ` 2024 YR4` amb espais al voltant, però Sentry només coneix `2024 YR4` (review de la PR #205).
- Si JPL cau més de 7 dies, els endpoints responen 503 fins que torni.

## Enllaços

- [[serveis-externs]], [[redis]], [[api]], [[model-de-domini]], [[nginx-proxy-manager]]
- [[0005-redis-nomes-com-a-cache-lazy]], [[0018-errors-rfc-9457-amb-codis-estables]], [[0037-fonts-de-meteorologia-i-contaminacio-luminica]]
