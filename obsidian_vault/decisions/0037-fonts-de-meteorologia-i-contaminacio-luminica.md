---
titol: "Fonts de meteorologia i contaminació lumínica de les zones d'observació"
tipus: adr
estat: acceptada
data: "2026-11-30"
us: ["TG-69", "TG-71"]
font: "Taiga: US TG-69 i TG-71 (criteris d'acceptació); decisions de Manel (30/11/2026); prova de les API d'Open-Meteo i lightpollutionmap.info (30/11/2026); classes de Bortle llegides per Manel al visor de lightpollutionmap.info (30/11/2026)"
etiquetes: [adr, integracions, meteorologia, contaminacio-luminica, zones-observacio, redis]
---

# ADR-0037 · Fonts de meteorologia i contaminació lumínica de les zones d'observació

## Context

La recomanació de zones d'observació (TG-71) necessita saber, per a cada zona, quants núvols hi haurà a l'hora de l'esdeveniment i com de brillant és el cel de nit. Les fonts no estaven fixades: [[serveis-externs]] només parlava d'«APIs meteorològiques i de contaminació lumínica». Les zones són 9, fixes i a Catalunya (TG-70, `zones.json`; vegeu [[model-de-domini#Zona d'observació (implementat al backend)]]).

Comprovat el 30/11/2026:

- **Open-Meteo** (`api.open-meteo.com/v1/forecast`) no demana clau, accepta diverses coordenades separades per comes en una sola crida i dona `cloud_cover` horari en % per a 16 dies comptant avui.
- **lightpollutionmap.info** té una API (`QueryRaster`) que respon «Invalid or missing authentication. Please request a key for API use.». El visor web és públic i mostra la classe de Bortle de cada punt (capa World Atlas 2015).

## Decisió

1. **Núvols: Open-Meteo**, sota demanda i amb cache a [[redis]] ([[0005-redis-nomes-com-a-cache-lazy]]). Una sola crida per a totes les zones que no siguin a la cache. URL configurable (`OPEN_METEO_URL`, només https); sense secret.
2. **Contaminació lumínica: classe de Bortle fixa per zona**, a `zones.json` (`bortle_class` i `bortle_source_url`) i a la columna `observation_zones.bortle_class` ([[postgres]]). La brillantor del cel canvia en anys, no en hores, i amb 9 zones fixes una API no aporta res. Els valors els va llegir Manel el 30/11/2026 al visor de lightpollutionmap.info (World Atlas 2015): Montsec (observatori i parc) i Aigüestortes, 3; Saldes, Castelltallat, Pujalt, Prades i la Morera de Montsant, 4; Garraf, 5.
3. **Nivell exposat:** `low` (Bortle 1–3), `medium` (4–5) i `high` (6–9). L'app mostra text, no nombres.
4. **Horitzó:** de l'hora actual a ara + 15 dies, però mai més enllà de les 23:30 UTC del dia 15. L'última hora de la previsió d'Open-Meteo és el dia 15 a les 23:00 UTC (i cobreix fins a mitja hora després), i amb 16 dies l'últim tram quedaria sense previsió. Fora de rang: 422 `OBSERVATION_TIME_OUT_OF_RANGE`. Límit de les 23:30 afegit a la review de la PR #187 (Raquel): entre les 23:30 i les 23:59 UTC, ara + 15 dies quedava sense previsió i donava 503.
5. **Si Open-Meteo falla:** previsió fresca d'1 h a la cache, i mai més enllà de mitjanit UTC (llavors Open-Meteo arriba a un dia més; sense això, la previsió d'abans de mitjanit deixava sense dades el final dels 15 dies). Una previsió sense cap hora amb núvols compta com a fallada i no es desa; si la crida falla, l'última previsió bona (fins a 24 h) i cap crida més durant 15 min; sense cap previsió que cobreixi l'instant, 503 `WEATHER_UNAVAILABLE` ([[0018-errors-rfc-9457-amb-codis-estables]]). Timeouts de 3 s (connexió) i 10 s per a tota la crida (`asyncio.timeout`: els de httpx són per fase), sense reintents, com les fonts d'esdeveniments ([[0031-fonts-d-esdeveniments-sota-demanda]]). Les peticions que arriben alhora amb la cache buida esperen una sola crida: un lock del `lifespan`, que n'hi ha prou amb un sol procés ([[0003-un-sol-proces-fastapi]]).

## Alternatives descartades

- **API de lightpollutionmap.info amb clau:** depèn que ens la concedeixin a temps i afegeix un secret per a un valor que no canvia.
- **Descarregar el ràster de l'atles mundial i consultar-lo al backend:** afegeix un fitxer de dades i codi geoespacial nou per llegir 9 punts que no canvien.
- **Horitzó de 16 dies:** l'últim dia quedaria sovint sense previsió i respondria 503.

## Conseqüències

- Afegir una zona demana llegir-ne la classe al visor i posar-la a `zones.json` amb la font; el loader la desa a cada arrencada. La migració `add_observation_zone_bortle_class` omple les 9 zones que ja hi havia.
- Les classes són una lectura manual: si es canvia de capa o d'atles, cal tornar-les a llegir totes.
- Si Open-Meteo deixa de funcionar més de 24 h, la recomanació respon 503 fins que torni.

## Enllaços

- [[serveis-externs]], [[redis]], [[postgres]], [[model-de-domini]]
- [[0005-redis-nomes-com-a-cache-lazy]], [[0018-errors-rfc-9457-amb-codis-estables]], [[0031-fonts-d-esdeveniments-sota-demanda]]
