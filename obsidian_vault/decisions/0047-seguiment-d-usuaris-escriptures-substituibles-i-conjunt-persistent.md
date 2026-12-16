---
titol: "Seguiment d'usuaris: escriptures substituïbles a la cua, conjunt de seguits persistent i bloqueig"
tipus: adr
estat: acceptada
data: "2026-12-10"
us: ["TG-62"]
font: "Taiga TG-62, tasques #742 a #750; decisions de l'autor (09/12/2026) sobre la cua («l'última guanya»), la targeta ràpida, la cache offline, el bloqueig i la confirmació en deixar de seguir; branques feature/TG-62-*"
etiquetes: [adr, backend, frontend, offline, seguiment, bloqueig]
---

# ADR-0047 · Seguiment d'usuaris: escriptures substituïbles a la cua, conjunt de seguits persistent i bloqueig

> [!note] Relació amb altres ADR
> Amplia [[0011-client-offline-sqlite-last-write-wins]] i [[0046-xat-a-la-cua-persistent-del-client]] amb un tipus d'operació que **substitueix** l'anterior. Segueix les convencions de dades d'[[0023-convencions-del-model-de-dades]] i els errors d'[[0018-errors-rfc-9457-amb-codis-estables]].

## Context

TG-62 permet seguir i deixar de seguir usuaris des de qualsevol lloc on es veu un usuari, també sense connexió. Seguir és una acció de commutació que la persona pot repetir de pressa: cinc tocs sense xarxa no han d'enviar cinc peticions, i l'estat final ha de ser el de l'últim toc. El motor de la cua (TG-66) fusiona crear + editar o crear + esborrar d'un mateix recurs, però no té cap operació que n'anul·li una altra del mateix tipus.

## Decisió

### Backend

1. **Taula `follows`** `(id, follower_id, followed_id, created_at)` amb `UNIQUE (follower_id, followed_id)`, `CHECK (follower_id <> followed_id)`, FK amb `ON DELETE CASCADE` als dos costats i dos índexs compostos per al cursor: `(followed_id, created_at DESC, id DESC)` i `(follower_id, created_at DESC, id DESC)`. UUIDv7 i `timestamptz` ([[0023-convencions-del-model-de-dades]]).
2. **Seguir i deixar de seguir són idempotents**: `POST` i `DELETE /api/users/{id}/follow` donen 204 quan la petició és vàlida, també si ja se seguia o ja no. Seguir està serialitzat amb `lock_pair` (`infrastructure/persistence/locks.py`, el mateix pany del xat directe) i fa `INSERT … SELECT … WHERE NOT EXISTS (bloqueig en qualsevol sentit) ON CONFLICT DO NOTHING`.
3. **Qui es pot seguir:** un mateix usuari no (422 `CANNOT_FOLLOW_SELF`); un compte suspès o bandejat no (422 `USER_NOT_FOLLOWABLE`; `ensure_followable` rep primitius i el servei llegeix el compte pel port `FollowAccounts`, amb el contracte d'import-linter «follows no importa altres features»); un esborrat o inexistent dona 404 `USER_NOT_FOUND`. Deixar de seguir sempre funciona. Cap d'aquests errors és reintentable.
4. **Bloqueig (TG-65):** si hi ha un bloqueig en qualsevol sentit, seguir dona 422 `FOLLOW_BLOCKED`, i **bloquejar esborra els seguiments dels dos sentits** dins la mateixa transacció.
5. **Llistes i comptadors** no inclouen comptes esborrats, suspesos ni banejats. Llistes amb cursor (`application/shared/cursor.py`, `limit` 1..100, 422 `INVALID_FOLLOW_CURSOR`). El perfil públic porta `followers_count`, `following_count` i `is_following` amb una sola `SELECT` i una sola cerca de sessió. `/me/following/ids` té un tope de 5000 ids. El repositori llança `ValueError` si `limit < 1` i tradueix una FK inexistent a `USER_NOT_FOUND`.
   Seguir i deixar de seguir tenen límit de peticions per IP al proxy (zona `follow_per_ip`, 10 r/s, ràfega de 100, 429 `RATE_LIMITED` en problem+json).
6. **Fites:** un seguiment nou registra `following` i `followers` amb el total acumulat (best-effort: si el motor falla, el seguiment no falla) i `list_progress` mostra el progrés real.

### Client

7. **Un sol tipus d'operació, `follow.set {user_id, following, display_name}`**, amb `resourceKey = 'user:<id>'` i l'opció nova **`supersede: true`** a `enqueue`: en encuar-la s'esborra, de manera **condicional**, la fila del mateix tipus i recurs que encara no s'ha intentat (`status = 'pending' AND attempts = 0`), als dos stores. Una fila que ja s'envia o s'ha intentat es respecta i la nova va al darrere (FIFO). No s'usen `.create` i `.delete`: `removeResource` esborraria totes les files del recurs.
8. **L'optimista s'aplica de forma síncrona**, abans de cap `await`, i després es cancel·len les lectures en vol amb el `cancelQueries` per defecte. Així un segon toc al mateix tick veu l'estat del primer. L'`enqueue` va serialitzat (cadena de promeses), la mutació té l'`scope` `follow:<id>` i, si hi ha una fila `follow.set` no fallida, la nova s'encua sempre amb `supersede` (el `drain` directe només si la fila ja s'ha intentat). La lectura d'ids se superposa amb les files `follow.set` en espera (`followOverlay`, `usePendingFollowIds`) i bloquejar descarta les files de l'usuari bloquejat.
9. **El conjunt de seguits i els comptadors propis es persisteixen** (`GET /api/users/me/following/ids`, prefix `['follows','me']` a `PERSISTED_PREFIXES`) perquè el botó mostri l'estat correcte sense connexió. Els perfils públics i les llistes no es persisteixen.
10. **«Des de qualsevol lloc»:** tocar un `UserName` obre una **targeta ràpida** (modal de vidre) amb avatar, comptadors, el botó i «Veure perfil». Les files de les llistes de seguidors i seguits porten el botó en línia.
11. **Deixar de seguir demana confirmació** (`ConfirmDialog`); seguir és instantani, amb un satèl·lit que orbita la icona (estàtic amb moviment reduït), hàptic d'èxit i anunci per a lectors.

## Conseqüències

### Positives

- Cinc tocs sense connexió deixen una sola operació, amb l'estat de l'últim toc, i la pantalla de pendents (`/pending`) mostra una fila amb el nom de la persona.
- `supersede` és genèric: un altre commutador futur (silenciar, favorit) el pot reutilitzar.
- Bloquejar no deixa seguiments fantasma.

### Negatives (assumides)

- Una cursa entre `supersede` i el buidatge: s'evita amb l'esborrat condicional de l'store (test determinista de la cursa `supersede`/`drain` i tests de propietats), però una fila que ja s'ha començat a enviar no es pot retirar i s'envia igualment abans de la nova.
- Les llistes de seguidors i seguits necessiten connexió (no es persisteixen).
- Si es bloqueja algú, la persona perd el seguiment sense avís.
- Un seguiment cap a un compte suspès o bandejat s'oculta (`is_following` fals, el `POST` dona 422); la fila es manté i reapareix si el compte es reactiva.
- Una persona bloquejada pot veure les llistes i els comptadors de qui l'ha bloquejat: decisió acceptada i documentada.
- Els comptadors no se superposen amb la cua: s'actualitzen quan el servidor respon (limitació coneguda).
- El focus que torna al botó d'origen no s'ha provat en dispositiu.
- Android: el toast dins del `Modal` no es pot descartar tocant-lo i s'esvaeix als 4 s.
- El tope de 5000 ids i el límit de peticions del proxy poden deixar fora seguits antics o frenar un client molt actiu.

## Alternatives descartades

- **`follow.create` i `follow.delete` amb la fusió existent:** la fusió només cobreix crear + esborrar d'una fila no intentada, i `removeResource` esborra totes les files del recurs.
- **Encuar-ho tot i resoldre al servidor:** envia peticions inútils i mostra un estat intermedi.
- **Persistir només les llistes:** costa molt més emmagatzematge i es desfasa.
- **Seguir sense confirmació en tots dos sentits:** deixar de seguir per error és massa fàcil en una acció d'un toc.

## US de Taiga relacionades

- TG-62 (#742 a #750).

## Enllaços

- [[0011-client-offline-sqlite-last-write-wins]]
- [[0046-xat-a-la-cua-persistent-del-client]]
- [[model-de-domini#Seguiments (implementat)]]
- [[frontend#Seguiment d'usuaris (TG-62)]]
