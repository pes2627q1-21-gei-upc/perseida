---
titol: "Dades tècniques dels esdeveniments: JSONB, càlcul en lectura i circumstàncies locals"
tipus: adr
estat: proposada
data: "2026-12-02"
us: ["TG-55"]
font: "Taiga: US TG-55 (criteris d'acceptació); decisions d'Oriol (02/12/2026 i review de les PR #220–#223 el 04/12/2026); codi a backend/app/domain/events/technical_data.py, backend/app/application/events/event_details_service.py i backend/app/infrastructure/events/; calendaris de la IMO de 2026 i 2027 (taula 5)"
etiquetes: [adr, backend, esdeveniments, serveis-externs, redis, privacitat, nginx]
---

# ADR-0043 · Dades tècniques dels esdeveniments: JSONB, càlcul en lectura i circumstàncies locals

## Context

TG-55 afegeix la fitxa tècnica d'un esdeveniment: dades pròpies de cada categoria (coet i missió d'un llançament, il·luminació i distància de la Lluna, radiant d'una pluja de meteors, tipus i vista local d'un eclipsi solar) i una explicació física curada en ca/es/en. [[0031-fonts-d-esdeveniments-sota-demanda]] va fixar les fonts i va descartar, per a una US que no ho demanava, calcular amb Skyfield o consultar el detall de l'USNO per als eclipsis solars; ara els criteris de TG-55 ho demanen. Les restriccions:

- El contracte [[contracte-esdeveniments]] és el que consumeix Spotwise ([[contracte-spotwise]]): no pot canviar.
- Cap font nova no pot gastar quota nova de Launch Library 2 (15 crides per hora) i l'USNO té una quota que no està documentada.
- La ubicació de l'usuari (`lat`/`lon`) és dada personal: no pot arribar als logs.
- Una dada que falla o és fora de rang no pot fer caure la fitxa.

## Decisió

1. **Columna `technical_data` (JSONB, nul·lable) a `astronomical_events`**, un objecte per categoria, sense índex (no s'hi filtra mai). Migració `73b992c432d4`; els esdeveniments anteriors i els de fonts que no en donen guarden `NULL`. A la frontera del domini és un `dict[str, Any] | None` (`AstronomicalEvent` i `EventDraft`), perquè els value objects de `technical_data.py` importen `models.py` i tipar-ho allà seria una importació circular. Els tipus forts viuen a `app/domain/events/technical_data.py`.
2. **Validació per categoria amb value objects** (`LaunchTechnicalData`, `LunarTechnicalData`, `MeteorShowerTechnicalData`, `SolarEclipseTechnicalData`): tots els camps són opcionals i un valor fora del seu rang físic passa a `null` amb un avís al log, mai a un 5xx. Les dades malformades de Launch Library s'ometen amb un avís que només identifica l'ID del llançament i el camp; els valors remots no s'escriuen als logs, i les cadenes amb NUL no arriben al JSONB de PostgreSQL. L'únic error que no s'empassa és una fitxa amb dades d'una altra categoria que la de l'esdeveniment: és un error nostre i respon 500 `INTERNAL_ERROR`.
3. **Contracte públic intacte i DTO separat.** `EventResponse` i el contracte amb Spotwise no canvien: no porten `technical_data`. La fitxa és `GET /api/events/{event_id}/details?lang=&lat=&lon=` (públic) i respon `EventDetailsResponse`, una unió discriminada per `category` amb un DTO per categoria. Tots els camps hi són sempre i són nul·lables (cap clau no manca). Unitats: `duration` en segons, `obscuration` com a fracció de 0 a 1, `illumination_pct` de 0 a 100 i el radiant en graus. Contracte a [[api#Fitxa d'un esdeveniment (TG-55)]].
4. **La Lluna es calcula en lectura, amb Skyfield i sense xarxa** (`SkyfieldLunarCalculator`), amb les efemèrides del repositori (`de421_2026_2030`): fora del rang no hi ha camps lunars i la resposta és 200. `apsis` vol dir **a prop** del perigeu (≤ 368.000 km) o de l'apogeu (≥ 400.500 km), no l'apsi exacte. `waxing` surt de la longitud eclíptica Lluna − Sol (creix si és a [0, 180)). El càlcul s'executa en un fil (`asyncio.to_thread`) darrere d'un `threading.Lock`, perquè no es pot demostrar que `jplephem` sigui segur amb fils des de les fonts instal·lades.
5. **Pluges de meteors:** les dades surten de la taula 5 dels calendaris de la IMO (`cal2026.pdf` i `cal2027.pdf`): radiant (AR/Dec en graus), velocitat d'entrada i índex de població. La constel·lació del radiant es deriva **una sola vegada** de l'AR/Dec amb el mapa de constel·lacions de la IAU de Skyfield i es desa al catàleg. Excepció decidida: el radiant de les Perseides cau a la frontera Perseu/Cassiopea i el mapa dona Cassiopea, però es desa `Per` perquè la pluja se la coneix com a de Perseu. La font `catalog` desa les dades al `technical_data` de cada esborrany, i la fitxa les llegeix de l'esdeveniment (no del catàleg pel títol).
6. **Eclipsis solars:** el tipus surt del títol de l'USNO (`Annular-Total` és híbrid). Les circumstàncies locals (magnitud, obscuració, durada i instant del màxim) vénen de `GET /api/eclipses/solar/date` de l'USNO, sense clau, només si es donen `lat` i `lon`:
   - Les coordenades s'arrodoneixen a 1 decimal (uns 11 km) abans de demanar-les i de cercar a la cache.
   - Clau de [[redis]] `eclipse:local:{data}:{lat:.1f}:{lon:.1f}`, TTL de 7 dies (la predicció no canvia; «cap eclipsi aquell dia» també es desa). Les respostes 400 de l'USNO que indiquen que no hi ha eclipsi o que no és visible des del lloc també són un resultat cachejable. Una fallada deixa una marca de 60 s i no es torna a cridar durant aquest temps.
   - Una sola crida local en vol per clau (un lock per clau) i un límit de sortida compartit pels dos adaptadors USNO —font anual i circumstàncies locals—: un token bucket de 30 crides per minut amb ràfega de 5. Aquest és un **sostre operatiu provisional**, confirmat per la persona responsable el 04/12/2026; no s'ha trobat una quota numèrica publicada per l'USNO. Només les crides reals a l'USNO consumeixen quota; una resposta de cache no en consumeix. El comptador és per procés i pressuposa una sola instància d'API, segons [[0003-un-sol-proces-fastapi]].
   - Cada crida té 3 s de timeout de connexió i un màxim total de 10 s; no es fan reintents.
   - Si l'USNO falla, la fitxa respon 200 sense dades locals.
   - La `duration` de l'USNO és la de l'eclipsi **visible al lloc**, no la de la totalitat.
7. **Launch Library 2:** el mapper desa nom del coet, família (la primera), proveïdor, estat, tipus de missió, òrbita i plataforma, amb cada text limitat a 200 caràcters, **de la mateixa crida** que ja es feia. Això matisa [[0031-fonts-d-esdeveniments-sota-demanda]]: les dades de la fitxa són o bé derivades en lectura (Lluna, eclipsis, explicacions) o bé desades de la mateixa crida de la font; cap font no gasta quota nova, i l'USNO local només es crida per demanda i amb cache.
8. **Explicacions físiques curades** a `data/event_explanations.json` (ca/es/en, text pla), versionades i mai generades en temps d'execució. Una clau que no hi és cau a la del pare (`solar.unheard_of` → `solar`). El catàleg es valida en arrencar. En un eclipsi híbrid, la protecció és obligatòria durant totes les fases parcials i anulars; només es mira directament sense protecció durant la totalitat dins la franja, quan la Lluna cobreix completament la cara brillant del Sol ([NASA: Eclipse Viewing Safety](https://science.nasa.gov/eclipses/safety/)).
9. **Privadesa de la ubicació:**
   - Un filtre del log d'accés d'uvicorn treu la query string dels camins `/api/events`.
   - Els avisos d'USNO i de caché no inclouen coordenades ni claus de cache: només la data, el nom del camp o el tipus d'error.
   - NPM desactiva els logs d'accés i d'error a `location ^~ /api/events` i al handler intern del 429, perquè la configuració heretada registra la URI completa. Això protegeix també les peticions antigues de `/api/events?lat=...&lon=...`; el cost és perdre els diagnòstics d'error de NPM per a aquestes rutes ([[nginx-proxy-manager#Límit de peticions (TG-351)]]).
10. **Frontend:** ruta oculta `/events/[id]` (la pestanya Esdeveniments passa a `events/index.tsx`), només en línia i sense cache fora de línia; el client arrodoneix la posició a 2 decimals abans d'enviar-la ([[frontend#Fitxa tècnica d'un esdeveniment (TG-55)]]).
    - **Ubicació automàtica (a validar per l'equip):** en obrir la fitxa d'un eclipsi solar el client demana la ubicació sense que l'usuari ho hagi de fer, i la pàgina no es bloqueja mai si es denega (es pot tornar a demanar i, després, anar als ajustos).
    - **Limitació coneguda:** l'API de detall no porta el títol, així que si l'esdeveniment no és a la llista de 30 dies del mapa, la capçalera mostra el genèric «Fitxa tècnica» i la categoria. Seguiment possible: passar el títol com a paràmetre de la ruta o afegir-lo a l'API.
    - Si hi ha `illumination_pct` però `waxing` és `null`, es manté el dibuix creixent per defecte; l'etiqueta accessible omet la direcció desconeguda. Comportament confirmat per la persona responsable el 04/12/2026.

## Conseqüències

### Positives

- Spotwise i el mapa no noten cap canvi: `EventResponse` és el mateix.
- Cap crida nova a Launch Library 2; l'USNO local té cache i una sola crida en vol per clau. Les peticions anuals i locals comparteixen el mateix token bucket de sortida, independent dels clients i del NAT.
- La Lluna i les explicacions funcionen sense xarxa; una font caiguda deixa dades a `null` sense fer fallar la fitxa.
- Les coordenades de l'usuari no surten del procés cap als logs ni a la cache amb més precisió d'1 decimal.

### Negatives (assumides)

- `technical_data` és un JSON sense esquema a PostgreSQL: la validació és només a l'aplicació, i un canvi de forma demana tolerància a les files antigues.
- Les efemèrides cobreixen del 2026 al 2030: fora, la fitxa lunar surt buida; cal regenerar-les com a l'ADR-0031.
- El catàleg de pluges i el JSON d'explicacions s'han de mantenir a mà (un any nou vol copiar la taula 5 de la IMO).
- L'arrodoniment d'1 decimal fa que el resultat local sigui el d'un punt a uns 11 km com a màxim.
- El lock del càlcul lunar serialitza les peticions lunars concurrents (cada càlcul dura mil·lisegons).
- El token bucket és per procés: si el backend s'escala a més d'un procés, cada procés tindria la seva quota. Caldria un comptador distribuït abans de desplegar així ([[0003-un-sol-proces-fastapi]]).
- El sostre USNO de 30 crides/minut i ràfega 5 és provisional perquè l'API no publica una quota numèrica; cal revisar-lo si USNO publica o comunica un límit.
- `rate-limit.conf` encara s'ha d'enganxar manualment a l'Advanced de NPM després que el CD copiï `http_top.conf`; l'ordre incorrecte pot deixar el proxy host fora de línia. L'automatització del CD és la issue **#819** de Taiga, prioritzada al Sprint 3.

## Decisions obertes

> [!todo] A validar per l'equip abans de passar l'ADR a `acceptada`
> Cap d'aquestes decisions no ha estat aprovada encara per l'equip; l'ADR continua `proposada` fins llavors.
>
> 1. **Ubicació automàtica** en obrir un eclipsi solar, o només amb un botó («Veure des d'aquí»). Vegeu el punt 10.
> 2. **Títol de la fitxa** d'un esdeveniment que no és a la llista de 30 dies: genèric «Fitxa tècnica» ara; alternatives, passar el títol per la ruta o afegir-lo a l'API (canvi de contracte).
> 3. **Focus visible a web** de `GelButton` i `QuietButton` (`shared/ui`): no dibuixen anell propi, i la fitxa els fa servir. No s'ha tocat a TG-55; cal una US pròpia (vegeu [[frontend]], «No comprovat encara»).
> 4. **Verificació en dispositiu real**: els tests comproven els quatre temes, contrast de la Lluna, el text al 200 % i els estats de la ruta, però no s'ha pogut provar TalkBack/VoiceOver ni les preferències del sistema en un dispositiu. Seguiment a la issue **#833** del Sprint 3.

## Alternatives descartades

- **Una taula per categoria o columnes soltes:** quatre taules, o moltes columnes nul·lables, per a dades que només es llegeixen amb l'esdeveniment, sense filtres.
- **Afegir `technical_data` a `EventResponse`:** canviaria el contracte amb Spotwise ([[contracte-spotwise#Regla de canvis]]) i engreixaria el mapa i el llistat.
- **Desar la Lluna a la base de dades:** es pot calcular en mil·lisegons i sense xarxa, i així no queda desfasada.
- **Generar les explicacions amb un model en temps d'execució:** no és determinista, no es pot revisar i té cost.
- **Cridar l'USNO sense arrodonir:** una clau de cache per persona i més coordenades personals a la cache.
- **Limitar les crides USNO per IP o pels paràmetres `lat`/`lon` a NPM:** el NAT de la UPC comparteix la IP entre clients i els paràmetres duplicats o codificats poden esquivar un `map` basat en `$arg_*`. El token bucket al backend limita les crides reals i s'agrega entre tots els clients.

## US de Taiga relacionades

- TG-55

## Enllaços

- [[0031-fonts-d-esdeveniments-sota-demanda]], [[0022-logging-json-global-amb-stdlib]], [[0018-errors-rfc-9457-amb-codis-estables]], [[0005-redis-nomes-com-a-cache-lazy]]
- [[contracte-esdeveniments]], [[model-de-domini#Esdeveniment astronòmic (implementat)]], [[api#Fitxa d'un esdeveniment (TG-55)]], [[serveis-externs#Esdeveniments astronòmics (TG-50)]], [[nginx-proxy-manager]], [[frontend]]
- [USNO: eclipsis solars](https://aa.usno.navy.mil/data/api), [Skyfield](https://rhodesmill.org/skyfield/), [calendari IMO 2026](https://www.imo.net/files/meteor-shower/cal2026.pdf) i [2027](https://www.imo.net/files/meteor-shower/cal2027.pdf)
