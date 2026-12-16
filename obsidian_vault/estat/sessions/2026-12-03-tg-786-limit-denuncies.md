---
titol: "Sessió 2026-12-03: límit de denúncies per usuària (TG-786)"
tipus: sessio
estat: vigent
data: "2026-12-03"
us: ["TG-80", "TG-786"]
font: "Taiga: tasca TG-786 (seguiment de la review de la PR #200); decisions de Raquel (03/12/2026)"
etiquetes: [sessio, backend, reports, rate-limit, tdd]
---

# Sessió 2026-12-03 · Límit de denúncies per usuària

Seguiment de TG-80, que ja és fusionada a `develop` (PR #200, #201 i #202). Branca `feature/TG-786-limit-denuncies`, des de `develop`.

## Taiga

- TG-80: subtasques 1/8 a 8/8 (TG-729 a TG-736) tancades. La US torna a In progress perquè TG-741 (imatges, en espera) i TG-786 continuen obertes.
- TG-786 a In progress.

## Decisions

- **Límit per defecte:** 5 denúncies per usuària cada 60 s (Raquel).
- **`Retry-After`:** igual a la finestra (60 s), que és el màxim que cal esperar, en lloc del TTL exacte de la clau de Redis. Així no cal canviar el `RedisSendRateLimiter` ni el seu port, que comparteixen el xat i els posts (Raquel). Els 429 dels posts continuen sense `Retry-After`.

## Què s'ha fet

- Backend: port `ReportRateLimiter`, `ReportsSettings` (`REPORTS_WRITE_RATE_LIMIT`, `REPORTS_WRITE_RATE_LIMIT_WINDOW_SECONDS`), `ReportService` amb comprovació del límit abans de cercar el contingut i *fail open* si Redis cau, `RateLimitedError.retry_after` i la capçalera al handler d'errors, i el 429 documentat a l'OpenAPI. Detall a [[api#Denúncies de contingut (TG-80)]] i [[redis]].
- Frontend: OpenAPI i `schema.d.ts` regenerats. El `ReportDialog` ja mostrava `RATE_LIMITED` en ca, es i en; s'hi ha afegit el test.
- Commits (TDD, ADR-0028): `370b8d9d test(reports)` en vermell, `fd9e6d61 feat(reports)` i `77d06251 test(reports)`, el test de regressió del diàleg, que ja passava.
- Verificació: tests unitaris de les denúncies, els posts, el handler d'errors i l'OpenAPI (164), integració de les denúncies amb PostgreSQL i Redis (127), jest de `ReportDialog` (29), ruff, mypy i tsc en verd.

## Entorn local

- `node_modules` del frontend tenia paquets buits (`typescript`, `picocolors`…): `pnpm install --frozen-lockfile --force`.
- La BD local tenia `content_reports` però `alembic_version` era a `c9a4e7d1b538`: `alembic stamp b7f4a2c9e815`, sense tocar les dades.

## Pendents

- Push i PR cap a `develop` (els fa la persona).
- Tancar TG-786 en fusionar; TG-741 continua en espera.
