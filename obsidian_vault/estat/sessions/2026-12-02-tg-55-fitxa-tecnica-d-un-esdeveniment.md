---
titol: "Sessió 2026-12-02: fitxa tècnica i explicació d'un esdeveniment (TG-55)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-55"]
font: "Taiga: US TG-55 (tasques #804 i les de la pila de PR); decisions d'Oriol (02/12/2026); codi a backend/app/*/events/ i frontend/src/features/events/"
etiquetes: [sessio, sprint-3, esdeveniments, fitxa-tecnica]
---

# Sessió 2026-12-02 · TG-55 (fitxa tècnica i explicació d'un esdeveniment)

## Objectiu

Implementar TG-55 de cap a cap: dades tècniques per categoria (llançament, Lluna, pluja de meteors, eclipsi solar), explicació física curada en ca/es/en, un endpoint propi sense tocar el contracte amb Spotwise i una pantalla de fitxa a l'app.

## Què s'ha fet

TG-55 es lliura com una pila de quatre PR apilades (`gh stack`), cadascuna amb TDD estricte (el test en vermell en un commit `test:` abans del `feat:`):

| Onada | Branca | Contingut |
|---|---|---|
| PR1 | `feature/TG-55-backend-model` | Value objects i ports del domini, columna `technical_data` (migració `73b992c432d4`), càlcul lunar amb Skyfield, mapper de Launch Library 2 i dades de pluges al catàleg |
| PR2 | `feature/TG-55-backend-endpoint` | Circumstàncies locals d'eclipsi de l'USNO, catàleg d'explicacions, `EventDetailsService`, `GET /api/events/{event_id}/details`, filtre del log d'accés i zona `events_geo_per_ip` al proxy |
| PR3 | `feature/TG-55-frontend-components` | Crida i hook (`getEventDetails`, `useEventDetails`), lògica de `details/`, components de `components/details/`, textos `events.details.*` ca/es/en i OpenAPI regenerat |
| PR4 | `feature/TG-55-frontend-pantalla` | Ruta oculta `/events/[id]`, pestanya `events/index.tsx` i el vault (tasca #804) |

- **Vault (tasca #804):** ADR-0040 i les notes llistades a «Canvis al vault».
- **Errors de testing:** tres notes a `estat/errors/` (vegeu més avall).

## Decisions preses

Totes aprovades per Oriol el 02/12/2026 i recollides a [[0040-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]] (estat `proposada` fins que l'equip l'accepti a la PR):

- `technical_data` JSONB nul·lable; `dict` a la frontera del domini per una importació circular; un valor fora de rang passa a `null` amb un avís.
- `EventResponse` i el contracte amb Spotwise no canvien; DTO separat per a la fitxa.
- Lluna calculada en lectura amb Skyfield, sense xarxa; `apsis` vol dir «a prop» (368.000 / 400.500 km); lock per al fil.
- Pluges: taula 5 de la IMO; constel·lació derivada una vegada. **Excepció: les Perseides es desen com a `Per`** (frontera Perseu/Cassiopea).
- Eclipsi solar: tipus pel títol de l'USNO; circumstàncies locals amb coordenades a 1 decimal, cache de 7 dies, marca de fallada de 60 s i una sola crida per clau.
- Launch Library 2: camps nous de la mateixa crida (cap quota nova), textos de fins a 200 caràcters.
- Explicacions curades a `event_explanations.json`, mai generades en execució.
- Privadesa: la query de `/api/events` es treu del log d'accés i la zona estricta del proxy.
- Frontend: ruta oculta `/events/[id]`, només en línia i sense cache fora de línia.

## Canvis al vault

- Nova: [[0040-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]] i entrada a [[00-index]].
- Actualitzades: [[model-de-domini#Esdeveniment astronòmic (implementat)]], [[contracte-esdeveniments]] (no canvia), [[api#Fitxa d'un esdeveniment (TG-55)]], [[serveis-externs#Fitxa tècnica (TG-55)]], [[frontend#Fitxa tècnica d'un esdeveniment (TG-55)]] i [[nginx-proxy-manager]].
- README de `backend/` actualitzats en els tres idiomes (`README.md`, `README.ca.md` i `README.es.md`).
- Errors: [[2026-12-02-tg-55-durada-local-descartada-en-el-viatge-json]], [[2026-12-02-tg-55-mutants-als-controls-de-rang-inabastables]] i [[2026-12-02-tg-55-quart-creixent-amb-banda-massa-estreta]].

## Qüestions obertes

- [ ] **Desplegament manual del proxy:** després que el CD copiï `http_top.conf`, cal tornar a enganxar `rate-limit.conf` a l'Advanced de NPM. Fins llavors la zona `events_geo_per_ip` no s'aplica. L'ordre és primer `http_top.conf` i després `rate-limit.conf` ([[nginx-proxy-manager]]).
- [ ] **Perseides:** confirmar a la PR que es desen com a `Per` (el mapa de la IAU dona Cassiopea per a l'AR 48, Dec +58).
- [ ] **Mutants per PR:** pendent d'anotar aquí la puntuació de mutmut (backend) i de Stryker (frontend) de cada PR. Dada coneguda: a `technical_data.py` la puntuació va passar del 59 % al 100 % amb `test_technical_data_checks.py`.
- [ ] **mutmut no s'executa de manera nativa a Windows:** es va executar en un contenidor Linux (`pyproject.toml`: «mutmut 3 no funciona a Windows natiu: executa'l a Docker»).
- [ ] **Taiga:** el MCP de Taiga falla amb «Failed to get project details»; els camps d'esforç (Actual Effort) s'han de desar per Chrome.

### Proposta per a `testing-mutation` (no aplicada)

No s'ha editat cap skill de `.agents/skills/`. Proposta perquè la persona responsable decideixi: afegir a la guia de `testing-mutation` que, quan la lògica es construeix en temps d'importació (fàbriques de controls de rang), cal provar la fàbrica directament amb la vora vàlida i el valor just després, perquè els tests a través dels value objects no hi arriben ([[2026-12-02-tg-55-mutants-als-controls-de-rang-inabastables]]). Si s'accepta, caldrà `node .agents/scripts/sync-skills.mjs`.

### Proposta per a `testing-tdd` o una convenció (no aplicada)

Un validador `before` ha de gestionar les formes serialitzades (text ISO 8601, etc.) i tenir un test de viatge d'anada i tornada per JSON ([[2026-12-02-tg-55-durada-local-descartada-en-el-viatge-json]]).

## Verificació visual

Feta en web contra un backend local amb dades sembrades, **només al tema `nit`** (el tema segueix l'esquema del sistema).

- Comprovat: Lluna (plena, nova, eclipsi lunar parcial), llançament amb totes les dades i tot nul (només capçalera i explicació), pluja de meteors, eclipsi solar (indicador d'ubicació) i 404 («Aquest esdeveniment ja no existeix.»).
- Defectes trobats i corregits després: text llarg de l'explicació sobre vidre translúcid (ara opac, `FlatGlass solid`) i constel·lació del radiant en abreviatura IAU (ara nom localitzat).
- Les dues correccions tenen test, però **no s'han tornat a mirar al navegador**.
- Un eclipsi solar el 2027 degrada a «sense circumstàncies locals» perquè l'USNO va retornar un 500: és el comportament dissenyat.

> [!todo] Pendent per a la persona responsable
> Temes `dia`, `posta` i `vermell`; mòbil i amples; text al 200 %; «Redueix la transparència» i «Redueix el moviment»; dispositiu real; contrast.

## US de Taiga

- TG-55
