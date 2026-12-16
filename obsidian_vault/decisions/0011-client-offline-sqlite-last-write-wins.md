---
titol: "Client offline amb SQLite i last-write-wins"
tipus: adr
estat: acceptada
data: "2026-12-04"
us: ["TG-85", "TG-66"]
font: "incepció 2 §6 (02-10-2026); frontend/README.md; memòria §2.5.3; Taiga: backlog (llistat de US, 2026-10-07); TG-66, tasques #787 i #788 i decisions de Raquel (04/12/2026)"
etiquetes: [adr, frontend, offline, sqlite, sincronitzacio]
---

# ADR-0011 · Client offline amb SQLite i last-write-wins

## Context

L'app mòbil ha de poder seguir funcionant sense connexió i sincronitzar-se més tard (incepció 2 §6, document del 02-10-2026). L'app es pensa per a Android i iOS, però de moment només es desplega Android.

## Decisió

L'app manté una base de dades local SQLite que fa de cua de sortida (outbox) i de cache de lectura. Els canvis es reenvien en recuperar la connexió i els conflictes es resolen amb la política last-write-wins.

## Concreció a TG-66 (04/12/2026)

Decisions de Raquel en implementar l'ADR (TG-66, tasques #787 i #788):

- **Last-write-wins al servidor.** Cada edició o esborrat que surt de la cua porta `client_updated_at`, l'hora en què es va fer al dispositiu. El servidor fa servir `t = min(client_updated_at, ara)`: un rellotge avançat no pot guanyar sempre. L'escriptura només s'aplica si `updated_at <= t`, i aquesta condició va **dins l'ordre SQL** (`UPDATE/DELETE ... WHERE id = :id AND updated_at <= :t`). Si no s'aplica, el servidor respon 409 `STALE_WRITE` amb l'extensió `current`, que porta el recurs tal com és ara. L'app refresca la cache i avisa del conflicte. Sense `client_updated_at`, `t` és ara i res no canvia per als clients antics. Ho fan servir les sortides i les publicacions; la regla pura és `app/domain/shared/last_write_wins.py`. Detall a [[api#Escriptures sense connexió (TG-66)]].
- **Idempotència de creació.** Les sortides i les publicacions accepten un `client_id` (UUID), amb `UNIQUE(autora, client_id)`, igual que el `client_message_id` del xat. Si arriba un reenviament, es retorna el recurs ja creat amb el mateix codi d'èxit. Es busca per `client_id` abans de validar, així que una sortida que ja ha començat també es retorna.
- **Sense last-write-wins:** les subscripcions (ja són idempotents) i el quiz (només s'hi respon un cop per dia).
- **Web.** `expo-sqlite` funciona a la web amb WASM i un worker, i per això la pàgina ha d'estar aïllada entre orígens. `/admin/` porta COOP `same-origin` (l'únic valor que aïlla la pàgina; per això el login amb Google a la web és una redirecció sencera i no una finestra emergent, TG-849) i COEP `credentialless` (no `require-corp`). La CSP hi afegeix `'wasm-unsafe-eval'` i `worker-src 'self' blob:`, i l'iframe de YouTube porta `credentialless`. Safari no suporta `credentialless`: hi haurà cache en memòria i un avís (PR 2 de TG-66). Detall a [[nginx-proxy-manager#Aïllament entre orígens per a expo-sqlite (TG-66)]].
- **Fusió a la cua.** Editar o esborrar sobre una creació mai intentada es fusiona amb ella.
- **Cache de lectura.** Només es persisteixen les consultes d'una llista blanca, per usuari, i s'esborren en tancar la sessió.
- **Conflictes visibles.** L'operació rebutjada es queda `failed` a la cua fins que la persona la descarta.
- **Dependències fixades:** `expo-sqlite` 58.0.18 i `expo-network` 58.0.6. La cache es persisteix amb `dehydrate`/`hydrate`, sense cap persistidor extern.

## Conseqüències

### Positives

- L'app continua funcionant sense connexió.
- Segons l'estratègia de proves, els elements desats a la cua local es reenvien en ordre i sense duplicats en recuperar la connexió (verificat amb la capa SQLite simulada).

### Negatives (assumides)

- No consten a les fonts.

## Alternatives descartades

- No consta cap alternativa discutida a les fonts.

## US de Taiga relacionades

- TG-66 (cua offline SQLite i sincronització last-write-wins)
- TG-85 (vault d'Obsidian)

## Enllaços

- [[frontend]]
- [[visio-general]]
- [[testing]]
- [[api]]
- [[0046-xat-a-la-cua-persistent-del-client]]
- [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]]
