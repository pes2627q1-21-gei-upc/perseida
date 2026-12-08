---
titol: "Sessió 2026-12-04 · TG-66 PR 1: last-write-wins al backend i expo-sqlite a la web"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-66"]
font: "Taiga TG-66, tasques #787 i #788; decisions de Raquel (04/12/2026); branca feature/TG-66-1-backend-web"
etiquetes: [sessio, offline, last-write-wins, sqlite, web]
---

# Sessió 2026-12-04 · TG-66 PR 1 (backend i web)

## Objectiu

Primera de les cinc PR apilades de TG-66 (cua offline SQLite i last-write-wins): el contracte del backend (tasca #787) i expo-sqlite a la web (tasca #788).

## Què s'ha fet

- **Backend (TDD: 8 commits `test:` abans dels `feat:`):**
  - last-write-wins a l'edició i l'esborrat de sortides i publicacions, amb `client_updated_at` i la condició a l'SQL;
  - 409 `STALE_WRITE` amb l'extensió `current`;
  - `client_id` idempotent a les creacions, amb `ON CONFLICT`;
  - migració `f3c6a9d2e481` (`posts.updated_at` amb backfill i `client_id` a les dues taules);
  - còpia de l'OpenAPI del frontend regenerada amb finals de línia LF.
  - Resultats: pytest 4163 verds, diff-cover 98 % i mutmut 91 % (informe del subagent backend).
- **Web:**
  - `expo-sqlite` 58.0.18;
  - `.wasm` com a asset de Metro i les capçaleres COOP/COEP al servidor de desenvolupament;
  - a `static.conf`, el bloc `/admin/` porta COEP `credentialless`, `'wasm-unsafe-eval'`, `worker-src 'self' blob:` i `.wasm` com a `application/wasm`;
  - iframe de YouTube amb `credentialless`;
  - test d'infra `infra/scripts/test-admin-headers.sh`, ara a la CI.
  - Prova a Chrome: la base s'obre a l'export servit per nginx.
- **Revisió de reviewer-arquitectura:** cap troballa crítica ni alta. S'han aplicat les baixes: s'ha tret `PostRepository.find_by_client_id`, que no es feia servir, s'ha deixat una sola descripció de `client_updated_at`, s'ha documentat `client_id` i s'han corregit els textos del test de capçaleres.

## Decisions preses

Totes són de Raquel (04/12/2026) i són a [[0011-client-offline-sqlite-last-write-wins#Concreció a TG-66 (04/12/2026)]]:
- El repositori llança `StaleWriteError(current)`.
- Un `client_id` repetit retorna el recurs original amb 201, encara que la sortida ja hagi començat o que el cos sigui diferent.
- `at` és opcional al domini i al repositori.
- Els cossos del POST i del PATCH de les publicacions van separats.
- Els textos de `STALE_WRITE` estan aprovats.
- `worker-src 'self' blob:` a la CSP.
- L'iframe de YouTube porta `credentialless` en aquesta PR.
- Els vídeos d'apod.nasa.gov i YouTube a Firefox van a la issue #832 (Sprint 3).

## Canvis al vault

- [[0011-client-offline-sqlite-last-write-wins]]
- [[api]], [[model-de-domini]], [[postgres]], [[nginx-proxy-manager]], [[frontend]]
- [[2026-12-04-tg-66-csp-bloqueja-el-worker-d-expo-sqlite]] (error de la prova manual)

## Pendent / següents passos

- [ ] Raquel revisa la PR 1 i decideix quan obrir l'stack (`gh stack`). Encara no s'ha fet cap push.
- [ ] Després del desplegament, tornar a enganxar `static.conf` a «Advanced» i fer les comprovacions `curl -sI`.
- [ ] PR 2 (`feature/TG-66-2-base-outbox`, tasques #789 i #790): base SQLite, connexió, avís, esborrat en tancar la sessió i motor de la cua.
- [ ] `pnpm lint` local falla per CRLF a la còpia de treball, en fitxers que no s'han tocat. Cal revisar la configuració de finals de línia.

## US de Taiga

- TG-66 (tasques #787 i #788 a In progress; issue #832)
