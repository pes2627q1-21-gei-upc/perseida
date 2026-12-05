---
titol: "Contracte de l'esdeveniment"
tipus: arquitectura
estat: vigent
data: "2026-12-05"
us: ["TG-50", "TG-351", "TG-52", "TG-51", "TG-53", "TG-76", "TG-55"]
font: "Taiga: TG-50 i tasca #387 (31/10/2026), TG-351 i TG-52; backend/app/infrastructure/events/schemas.py i backend/tests/fixtures/events/; review de la PR #76 i comentari de TG-50 (02/11/2026); respostes de Spotwise (novembre de 2026) i decisió de Raquel sobre els eclipsis (16/11/2026); TG-51, tasques #549 a #551 i #556 (19/11/2026); TG-51, tasques #552 a #555 (21/11/2026); TG-55 i ADR-0043 (04/12/2026)"
etiquetes: [arquitectura, contracte, esdeveniments, api, spotwise]
---

# Contracte de l'esdeveniment

Forma única d'un esdeveniment astronòmic a l'API de Perseida. La fan servir el mapa (TG-52), els endpoints per a Spotwise (TG-351, vegeu [[contracte-spotwise]]), el llistat (TG-51) i les subscripcions (TG-53). Es va publicar a la tasca #387 de TG-50 perquè aquestes US poguessin treballar amb mocks des del primer dia.

- **Codi:** `EventResponse` a `backend/app/infrastructure/events/schemas.py`; categories a `EventCategory` (`backend/app/domain/events/models.py`).
- **Persistència:** taula `astronomical_events` (TG-351, tasca #474); la ubicació es desa en dues columnes `latitude`/`longitude`. Detall a [[model-de-domini#Esdeveniment astronòmic (implementat)]].
- **Exemples (mocks):** `backend/tests/fixtures/events/` (un per categoria, amb i sense ubicació). El test `tests/unit/infrastructure/events/test_event_response_contract.py` comprova que compleixen el contracte.
- **Proves d'integració (TG-351, tasca #478):** `tests/integration/test_events_api.py` desa aquests exemples a PostgreSQL i comprova que `active` i `upcoming` els retornen exactament (camps, `null` explícits, dates en UTC i ordre), i que els paràmetres invàlids responen 422 en problem+json.
- **Endpoints (TG-351, tasca #475; TG-51):** públics; responen un array JSON directe d'esdeveniments, ordenat per `starts_at`.
  - `GET /api/events/active?date=AAAA-MM-DD`: esdeveniments que se solapen amb el dia UTC indicat (per defecte, avui).
  - `GET /api/events/upcoming?days=N`: esdeveniments que comencen dins de `[ara, ara + N dies)`; `N` de 1 a 30, per defecte 7.
  - `GET /api/events` (llistat filtrable, TG-51): esdeveniments que se solapen amb `[from 00:00Z, to + 1 dia 00:00Z)`, ordenats per `starts_at` i després per `id`. Filtres:
    - `category`, que es pot repetir; sense cap, totes.
    - `from` i `to` (`AAAA-MM-DD`, dies UTC, `to` inclòs); per defecte `from` és avui i `to`, 30 dies després de `from`; el rang no pot passar de 90 dies.
    - `lat`, `lon` i `radius_km` (1–20.000, per defecte 500): hi surten els esdeveniments amb ubicació dins del radi i **sempre** els que tenen `location: null`. La consulta és `ST_DWithin` sobre `geography`, la mateixa expressió de l'índex GiST (`LOCATION_GEOGRAPHY`), i un test d'integració comprova amb `EXPLAIN` que l'índex filtra per distància.
    - Com `active` i `upcoming`, passa per `EventService`, que refresca les fonts sota demanda (TG-50) després de validar els filtres.
    - L'app (pestanya Esdeveniments) l'usa amb rangs de 7, 30 o 90 dies des d'avui i sense `radius_km`; la distància a l'usuari la calcula el client, perquè la resposta no la porta (vegeu [[frontend#Llistat filtrable d'esdeveniments (TG-51)]]).
  - `GET /api/events/{event_id}/calendar.ics` (TG-76): exporta un sol esdeveniment com a fitxer iCalendar. Vegeu [[#Exportació al calendari (TG-76)]].
  - Una data que no sigui `AAAA-MM-DD` vàlida o un `days` fora de rang responen 422 `VALIDATION_ERROR` (RFC 9457). A `GET /api/events`, també `from` posterior a `to`, un rang de més de 90 dies, una categoria desconeguda, `lat` o `lon` fora de rang, només un dels dos, o `radius_km` sense coordenades.
- **OpenAPI (`/api/docs`, tasca #476):** cada endpoint documenta la semàntica, els paràmetres i les respostes 422, 429 (del proxy, `RATE_LIMITED`) i 500 en problem+json. L'exemple de resposta (les fixtures `launch` i `lunar`, a `EVENT_EXAMPLES`) va dins la descripció i no al camp `example`, perquè FastAPI genera l'OpenAPI amb `exclude_none` i hi esborraria els `null`. Un test comprova que és igual a les fixtures.
- **Regenerar l'OpenAPI:** en canviar els endpoints o aquest esquema, es regeneren la còpia `frontend/openapi/openapi.json` (la comprova `tests/unit/infrastructure/test_openapi_copy.py`) i els tipus `frontend/src/shared/api/schema.d.ts`:

```bash
cd backend && uv run python -m scripts.export_openapi && cd ../frontend && pnpm api:generate
```

## Camps

Tots els camps hi són sempre: els opcionals valen `null`, mai s'ometen.

| Camp | Tipus | Regles |
|---|---|---|
| `id` | UUID (`format: uuid` a l'OpenAPI) | UUIDv7 ([[0023-convencions-del-model-de-dades]]); estable, s'hi lliguen subscripcions i sales de xat |
| `title` | text | No buit; en l'idioma de la font |
| `summary` | text | Descripció breu, no buida; en l'idioma de la font |
| `category` | `lunar` \| `solar` \| `meteor_shower` \| `launch` | Valors tancats fixats per TG-50 i acceptats per Spotwise. Un eclipsi de lluna és `lunar` i un de sol, `solar` |
| `starts_at` | data i hora | ISO 8601 amb zona horària; es retorna en UTC (`Z`) |
| `ends_at` | data i hora | Igual que `starts_at`; mai anterior. Igual a l'inici si l'esdeveniment és instantani (p. ex. lluna plena) |
| `location` | `{latitude, longitude}` o `null` | Latitud −90..90 i longitud −180..180; `null` si és visible des de qualsevol lloc |
| `source_url` | text o `null` | Només `https`; es publica normalitzat, sense blancs als extrems |

Qualsevol altre camp es rebutja.

> [!info] Idioma dels textos
> `title` i `summary` arriben en l'idioma de la font (Launch Library 2 és en anglès) i els esdeveniments calculats per Perseida es generen en anglès. L'app tradueix la `category`. Decisió de Manel (SM), registrada en un comentari de TG-50 a Taiga (02/11/2026).

## Exemple

Dades d'exemple, no reals:

```json
{
  "id": "01a19288-a3f6-7576-a37b-8926ca81b8fe",
  "title": "Falcon 9 Block 5 | Starlink Group 10-12",
  "summary": "A batch of Starlink satellites launched from Cape Canaveral SLC-40.",
  "category": "launch",
  "starts_at": "2026-11-03T21:15:00Z",
  "ends_at": "2026-11-03T23:45:00Z",
  "location": { "latitude": 28.5618, "longitude": -80.577 },
  "source_url": "https://ll.thespacedevs.com/2.3.0/launches/00000000-0000-4000-8000-000000000000/"
}
```

## Exportació al calendari (TG-76)

`GET /api/events/{event_id}/calendar.ics`: públic, retorna un sol esdeveniment com a iCalendar (RFC 5545). La ruta és definitiva (era provisional a la US). Codi: `EventCalendarService` (`application/events/calendar_service.py`), port `EventCalendarRenderer` al domini i adaptador `IcalEventCalendarRenderer` (`infrastructure/events/calendar.py`), l'únic que importa `icalendar` 7.3.2. El servei llegeix amb `EventRepository.get` i no refresca les fonts externes.

- **Resposta:** 200 amb `Content-Type: text/calendar; charset=utf-8` i `Content-Disposition: attachment; filename="perseida-<event_id>.ics"` (el nom ve de l'identificador, mai del títol). Un esdeveniment ja acabat també s'exporta.
- **Contingut:** un `VCALENDAR` (`VERSION:2.0`, `PRODID:-//Perseida//Events//EN`) amb un sol `VEVENT`: `UID` `<event_id>@perseida`, `DTSTAMP`, `DTSTART` i `DTEND` en UTC, `SUMMARY` (títol), `DESCRIPTION` (resum i, si és `https`, l'enllaç de la font) i `URL` (només si és `https`; un enllaç d'un altre esquema no surt enlloc del fitxer), `CATEGORIES` (la categoria) i `GEO` si hi ha ubicació. Els camps `null` s'ometen.
- **Estabilitat:** el `UID` és estable, de manera que tornar a importar l'esdeveniment l'actualitza en lloc de duplicar-lo. Dues peticions seguides donen el mateix `UID`, `DTSTART` i `DTEND` (criteri 3). `DTSTAMP` és el rellotge (injectat a l'adaptador), no l'inici: sense `METHOD`, RFC 5545 §3.8.7.2 el llegeix com a darrera revisió, i un valor fix faria que un calendari pogués ignorar un canvi que no toqui l'hora d'inici (review de la PR #246, 05/12/2026).
- **Instantanis:** si `ends_at` és igual a `starts_at`, `DTEND` és `starts_at` + 1 hora, perquè el calendari el mostri com a bloc (decisió confirmada).
- **Seguretat del text (ADR-0024):** l'escapament dels salts de línia, comes, punts i coma i barres invertides, i el plegat de línies a 75 octets, el fa `icalendar`; un títol amb `\r\n` o amb text com `END:VEVENT` no pot injectar camps.
- **Errors (RFC 9457):** 404 `EVENT_NOT_FOUND`; 422 `VALIDATION_ERROR` si `event_id` no és UUID; 429 i 500 documentats a l'OpenAPI.
- **Límits:** un esdeveniment per fitxer (cap feed `webcal://`), sense `VALARM` i només UTC.

## La fitxa tècnica no canvia aquest contracte (TG-55)

`GET /api/events/{event_id}/details` ([[api#Fitxa d'un esdeveniment (TG-55)]]) és un DTO a part (`EventDetailsResponse`, unió discriminada per `category`). **`EventResponse` no porta cap camp nou** (ni `technical_data`) i els endpoints que el retornen, inclosos els que consumeix Spotwise, responen igual que abans ([[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]]). Per tant no cal notificar Spotwise.

## Regla de canvis

> [!success] Acceptat per Spotwise
> Spotwise ha acceptat el format i els quatre valors de `category`, inclòs `launch`, i no demana cap camp més (vegeu [[contracte-spotwise#Respostes de Spotwise (novembre de 2026)]]).

> [!warning] Canvis del contracte
> Un canvi d'aquest esquema canvia el contracte amb Spotwise: s'ha de notificar i justificar (vegeu [[contracte-spotwise#Regla de canvis]]) i s'han d'actualitzar els exemples i aquesta nota a la mateixa PR.

## Enllaços

- [[contracte-spotwise]], [[serveis-externs]], [[model-de-domini]], [[api]]
