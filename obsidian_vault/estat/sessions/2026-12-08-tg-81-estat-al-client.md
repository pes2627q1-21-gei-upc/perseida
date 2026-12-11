---
titol: "TG-81: l'autora veu l'estat de moderació als xats i a les publicacions (7/8)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-81"]
font: "US TG-81, tasca #713; branca feature/TG-81-moderation-frontend, apilada sobre feature/TG-81-moderation-api (PR #270)"
etiquetes: [sessio, moderacio, frontend]
---

# Sessió 08/12/2026 · TG-81, estat de moderació al client (7/8)

## Objectiu

Que l'autora vegi que el seu missatge o la seva publicació s'està avaluant o està en revisió, als dos xats i a les publicacions, en ca/es/en, amb WCAG 2.2 AA i l'estètica «Frutiger Cosmo» (criteri 10 de la US). Inclou la troballa mitjana de la review de la 6/8: el client no feia servir l'estat de l'ack, es quedava la primera còpia d'un missatge i descartava `moderation.status`.

## Què s'ha fet

Tres cicles TDD, cada `test:` abans del seu `feat:` o `fix:`:

- **1. Dades** (`9a6984de`, `d1bd1c04`):
  - l'ack de `message` i `dm.send` dona l'estat del missatge (`ackedStatus`);
  - `addMessage` actualitza l'estat d'un missatge que ja hi és quan arriba la difusió aprovada;
  - `socketClient` encamina `moderation.status` al canal privat (`PRIVATE_FRAMES`), `useLiveConversation` actualitza el missatge als dos xats i `usePostModerationUpdates` torna a llegir les publicacions;
  - mòdul nou `chat/moderationStatus.ts`.
- **2. Visual** (`0fc4171c`, `e0d66a0c`):
  - `ModerationNote` (icona Phosphor `HourglassMedium`/`Eye` i text, color secundari) a les bombolles pròpies i a la fila de meta de `PostItem`;
  - l'autora veu el text de `pending_revision` i l'edita a partir d'aquest;
  - claus `moderation.status.{pending,in_review}` i `moderation.onlyYou` en ca/es/en.
- **3. Correccions de la review** (`93b572cc`, `9b92c342`, `2dc3034b`): listener de publicacions condicional, nota oculta al lector dins la bombolla, `withStatusOf` robust, `flexShrink` i nits (commit de refactor).

Detall a [[frontend#Estat de moderació al client (TG-81, tasca 7/8)]].

### Review de la PR #274 (09/12/2026)

Quatre cicles TDD més, cada `test:` en vermell abans del seu `fix:`, i un refactor:

- **El veredicte d'una publicació no es perd:** `usePostModerationUpdates` torna a llegir les publicacions en començar a escoltar amb el socket obert i en reconnectar.
- **El que arriba en viu valida l'estat:** `addLive` no fa servir un estat que el client no coneix.
- **Una resposta antiga de l'historial no fa tornar enrere un veredicte:** `verdicts` i `withVerdicts`.
- **El pas a revisió s'anuncia al lector de pantalla:** `ModerationNote`.
- **Fora `CHAT_MESSAGE_REJECTED`:** surt dels tests del frontend (ara fan servir `CHAT_MESSAGE_TOO_LONG`), de les traduccions i del catàleg de `gestio-errors`.

Decisions de la persona responsable: recordar l'últim veredicte per missatge, anunciar només el pas a revisió i crear una tasca de Taiga per moure `ModerationNote` i `moderationStatus.ts` a `src/shared`.

### Segona review i rebase sobre `develop` (09/12/2026)

- **Anunci del pas a `approved` (`oorbea`):** no s'afegeix. La decisió es manté: només s'anuncia l'entrada a `in_review`, perquè `approved` és l'estat normal d'un missatge i no mostra cap nota; anunciar-lo faria sorollar el lector de pantalla a cada missatge propi. Ja és a [[frontend#Estat de moderació al client (TG-81, tasca 7/8)]].
- **Rebase sobre TG-66:** el xat ja no envia des dels *hooks* (TG-792, [[0046-xat-a-la-cua-persistent-del-client]]), de manera que el canvi de l'ack ha passat als executors de la cua: `chat.message` i `dm.message` tornen `moderation_status` i `useLiveConversation` el llegeix de l'esdeveniment `sent`. Els tests de `sendMessage` d'aquesta capa s'han reescrit sobre la cua.
- **`CHAT_MESSAGE_REJECTED`:** TG-66 hi havia afegit usos nous (la llista de codis permanents de `queuedMessages.ts` i proves de l'outbox); s'han tret també, perquè el backend ja no l'envia.
- **`409 STALE_WRITE` de les edicions concurrents (capa 4/8):** no cal canvi al client. El motor de la cua ja tracta aquest codi com un conflicte (`failed` fins que la persona el descarta, la memòria cau pren la publicació del servidor), així que una edició no es perd en silenci.

### Tercera review i rebase sobre `develop` amb les capes 1-6 (10/12/2026)

Review de `raquelrubiosuarez`. Les capes 1-6 ja són a `develop` (squash), de manera que la 7/8 s'hi ha rebasat directament.

- **Una lectura antiga feia tornar un `approved` a «En revisió»:** `withVerdicts` ara compara l'ordre `pending` < `in_review` < `approved`, i el veredicte recordat ja no es poda. La poda s'havia de treure perquè, al xat directe, la lectura per marcar com a llegit no compta com a `isFetching`: el veredicte s'oblidava abans que arribés la resposta antiga, també de `pending` a `approved` ([[2026-12-10-tg-81-veredicte-podat-abans-de-la-lectura-antiga]]). `withStatusOf` no canvia: entre trames guanya l'última.
- **`moderationStatus.ts` i `ModerationNote`:** moguts a `src/shared/moderation`. No s'ha creat cap tasca de Taiga: el moviment s'ha fet en aquesta PR (decisió de la persona responsable).
- **Verificació després del rebase:** `eslint`, `tsc` i el client d'API sense diferències; Jest amb 416 suites i 5739 tests (99,16 % de línies i 95,96 % de branques; 102/102 línies noves cobertes); Stryker sobre les línies canviades contra `develop`: 14 fitxers, 272 mutants avaluats, 92,28 % (243 morts, 8 per temps, 21 supervivents).

## Decisions preses

Les ha preses la persona responsable (pla de la tasca #713 i review):

- **Textos:** `pending` → «S'està avaluant» / «Se está evaluando» / «Being checked»; `in_review` → «En revisió» / «En revisión» / «Under review»; per al lector, a més, «Només tu el veus fins que s'aprovi». Amb `approved` no es mostra res.
- **Ubicació i aspecte:** línia d'estat amb icona dins la bombolla, amb el mateix patró que «s'està enviant»; a `PostItem`, a la fila de meta. Icona Phosphor `regular` i color de text secundari, perquè no és un error.
- **Publicació aprovada amb edició pendent:** l'autora en veu el text de `pending_revision` amb el seu estat i el formulari parteix d'aquest text.
- **Dades:** un ack sense estat o amb un valor desconegut dona `pending`; l'estat pot retrocedir (guanya l'últim que arriba); una trama amb tipus o estat desconeguts es descarta.
- **Peça comuna i claus compartides:** `ModerationNote` dins la feature `chat`, reutilitzada des de `PostItem`; claus `moderation.*` i no `chat.message.*`/`posts.item.*`. Etiqueta d'accessibilitat composta amb «. ».
- **Review:**
  - `EventPosts` només escolta els veredictes, amb `PostModerationListener`, mentre l'autora té alguna publicació pròpia no aprovada o amb `pending_revision` (ja no calen els mocks de `shared/realtime` als 6 tests que munten `EventPosts`);
  - dins la bombolla, la nota queda oculta al lector, perquè l'etiqueta de la bombolla ja inclou l'estat; a `PostItem` es manté accessible;
  - `moderationStatus.ts` i `ModerationNote` es van quedar a `features/chat` com a excepció; el 10/12/2026 s'han mogut a `src/shared/moderation` (vegeu la tercera review);
  - `withStatusOf` no toca l'estat si la difusió no en porta un de vàlid; `flexShrink` al text de la nota; comentaris partits, nom `newText` i ordre dels imports;
  - no s'aplica: la invalidació per veredictes d'altres esdeveniments (la trama no porta `event_id`; cost acceptable).
- **PR:** una sola (158 mutants, per sota del llindar de divisió).

## Verificació

- Suite completa del frontend: 327 suites i 4454 tests en verd; `tsc` i `eslint` nets.
- Stryker: 158 mutants comptats en 11 fitxers contra `origin/feature/TG-81-moderation-api`, abans del cicle 3. Resultat després del cicle 3: 188 mutants en 12 fitxers contra `origin/feature/TG-81-moderation-api` (181 avaluats; la resta, estils amb `Stryker disable`), score 92,27 % (163 morts, 4 per temps, 14 supervivents).
- Cobertura del codi nou: 100 % de les línies noves (64/64, lcov contra la base real); global 99,23 % de línies i 95,76 % de branques (327 suites, 4454 tests).
- Cada vermell es va reproduir al worktree principal abans d'aplicar el verd.

## Review

`reviewer-arquitectura` sobre `f8c235b6..e0d66a0c`: cap troballa crítica; l'alta era el vault pendent (fet en aquesta sessió). Les mitjanes, baixes i nits, amb la decisió de la persona, són a [[#Decisions preses]]. TDD, l'ajust d'expectatives d'objecte exacte (TG-740) i les lliçons de TG-669 i TG-671 es van considerar correctes.

## Errors

- [[2026-12-08-tg-81-pnpm-al-worktree-va-treure-babel-runtime]]
- [[2026-12-10-tg-81-veredicte-podat-abans-de-la-lectura-antiga]]

## Canvis al vault

- [[frontend]]: secció «Estat de moderació al client (TG-81, tasca 7/8)», amb l'excepció a la regla de les tres features, i retocs de l'ack, de `useChatSocket`, de les trames privades i de `PostItem`.
- [[api]]: el callout de pendents de la 7/8 passa a nota de fet.
- [[2026-12-08-tg-81-pnpm-al-worktree-va-treure-babel-runtime]]: error d'entorn nou.

## Pendent / següents passos

- [ ] Obrir la PR (draft, apilada sobre #270, posició 7 de la pila #267) i review d'una altra persona.
- [ ] Comprovar visualment l'alineació de la nota a la fila de meta de `PostItem` als quatre temes.
- [ ] Fora d'abast: la previsualització de l'estat a les llistes de converses i de sales.
- [ ] 8/8: esmena formal de les ADR 0030, 0033 i 0034 i ADR del worker.
- [ ] La imatge `/media/` d'una publicació pendent continua accessible per URL.
- [ ] Cua de revisió humana; fins llavors, producció amb `MODERATION_ENABLED=false`.
- [x] Moure `moderationStatus.ts` i `ModerationNote` a `src/shared`: fet el 10/12/2026.
- [x] Comprovar amb TalkBack en un Android que el pas a revisió s'anuncia dins la bombolla (jest no ho pot demostrar): provat per la persona responsable el 10/12/2026 (Expo Go, pila E2E) i funciona.

## US de Taiga

- TG-81
