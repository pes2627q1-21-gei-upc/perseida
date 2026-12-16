---
titol: "Review de la pila TG-55 (#220–#223)"
tipus: sessio
estat: vigent
data: "2026-12-04"
us: ["TG-55"]
font: "Conversa de review de les PR #220–#223; gh stack; Taiga"
etiquetes: [sessio, review, pull-requests, tg-55]
---

# Sessió 2026-12-04 · review de la pila TG-55

## Objectiu

Llegir les quatre PR i les converses de review de l'stack, validar cada observació al codi i aplicar les correccions confirmades per la persona responsable.

## PR revisades i canvis

- **#220 — model i persistència:** es validen dades malformades de Launch Library 2, s'ometen els camps insegurs i els logs només identifiquen l'ID del llançament i el camp. Les cadenes amb NUL no arriben a PostgreSQL. Commits de test i correcció separats.
- **#221 — endpoint i USNO:** s'elimina el límit d'entrada per IP/query de l'USNO, inadequat darrere del NAT compartit de la UPC, i es limita la crida de sortida real amb token bucket de 30/minut i ràfega 5. Cache hits no consumeixen quota; timeout de connexió 3 s i màxim total 10 s; no es reintenta. Els 400 «no eclipse/not visible» es cachegen com a resultat buit. Es redaccionen els logs de cache i es desactiven els logs NPM d'accés/error a les rutes d'esdeveniments i al 429 intern, també per a les querys antigues de `/api/events`.
- **#222 — components:** `InstrumentGrid` respon a `fontScale`; `PhaseDisc` guanya contrast opac i etiquetes d'accessibilitat localitzades.
- **#223 — pantalla:** en recuperar el focus es porta el focus web al títol; cada visita/ID reinicia estat i scroll. Al web, la geolocalització denegada mostra instruccions localitzades, i els errors de xarxa permeten reintentar. L'UUID malformat respon 422.
- La review final va trobar que `InstrumentCard` amagava l'etiqueta del disc de fase de la Lluna als lectors de pantalla. La targeta anuncia ara també «Lluna creixent/minvant» segons la dada localitzada; el test cobreix tots dos casos.

Les quatre branques s'han rebased localment seguint l'ordre de l'stack. Els conflictes entre les traduccions de #222 i #223 i entre `PhaseDisc` s'han resolt preservant els canvis funcionals i d'accessibilitat de totes dues PR.

## Decisions confirmades

- Radiants: límits oficials de constel·lació de la IAU, amb l'excepció `Per` per a les Perseides; el nom es mostra localitzat.
- La protecció de quota és al client de sortida USNO agregat al procés de backend perquè els usuaris comparteixen NAT.
- UUID malformat: 422.
- Els errors de xarxa també tenen estat de reintent al web.
- El problema de logging antic de `/api/events` és factible dins #221 i s'ha corregit, no s'ha separat.
- L'ADR passa a [[0043-dades-tecniques-dels-esdeveniments-en-jsonb-i-calcul-en-lectura]]: ADR-0040 és de TG-75, ADR-0041 és de TG-101 i ADR-0042 està assignat a la branca activa de TG-663.

## Verificació

- **#220:** 29 tests dirigits passats; Ruff, format i `uv run mypy .` passats.
- **#221:** 230 tests unitaris i 37 tests d'integració passats; `infra/scripts/test-rate-limit.sh` confirma que el límit general continua actiu, les crides a detalls no es bloquegen per query i els logs NPM no exposen coordenades; Ruff i mypy passats.
- **#222:** suite d'esdeveniments (507 tests abans del rebase) i 23 tests dirigits després de la correcció, typecheck, lint i Prettier passats.
- **#223:** suite d'esdeveniments completa, després del rebase i les correccions finals, 43 suites / 613 tests passats. La regressió d'accessibilitat nova va fallar en vermell amb l'etiqueta incompleta; després de corregir-la, les dues suites dirigides van passar (54 tests), així com TypeScript, ESLint i Prettier.
- **#223, correcció de CI:** el test de `EventDetailsRoute` estava dins `src/app`, on Expo Router el detectava com una ruta. S'ha mogut a `src/features/events/routes.test.tsx` en el commit `be5d4906`. Després del canvi, els 3 tests de rutes (23 assertions), `pnpm test --coverage --ci` (300 suites / 3.728 tests), `pnpm lint` i `pnpm typecheck` passen localment.
- Les proves visuals i d'accessibilitat en dispositiu Android/iOS no es poden completar en aquest entorn. La validació manual de dispositius, TalkBack/VoiceOver, preferències del sistema i text ampliat queda a Taiga **#833**, al Sprint 3.
- La CI de les #220–#222 és verda. La #223 va fallar inicialment perquè detectava el test sota `src/app`; després de moure'l, la CI sobre `be5d4906` també ha acabat verda (backend 3m30s, frontend i Stryker 13m9s, Sonar 1m39s i Docker 39s). No s'han recuperat les puntuacions numèriques exactes de mutmut/Stryker de les execucions.

## Taiga i pendents

- **#819**, automatitzar al CD la configuració `rate-limit.conf` de l'Advanced de NPM, ja és al Sprint 3.
- **#833**, verificar la fitxa TG-55 en dispositius reals, creada al Sprint 3.
- No s'ha trobat una quota numèrica oficial publicada per l'USNO. La persona responsable ha confirmat 30 crides/minut i ràfega 5 com a sostre operatiu provisional; cal revisar-lo si USNO publica o comunica un límit.
- L'ADR continua `proposada` fins que l'equip l'accepti. Queden per decidir la geolocalització automàtica en obrir un eclipsi i el títol quan l'esdeveniment no és a la llista; la millora general del focus visible de `GelButton`/`QuietButton` queda fora de TG-55.
- Sostre USNO provisional confirmat per la persona responsable: 30 crides/minut i ràfega 5; revisar-lo si USNO publica o comunica una quota oficial.
- En dades parcials de Lluna amb `illumination_pct` conegut i `waxing=null`, es manté el disc creixent per defecte; l'etiqueta accessible omet la direcció desconeguda.
- Les respostes de seguiment es van publicar a les [PR #220](https://github.com/pes2627q1-21-gei-upc/perseida/pull/220#issuecomment-7413497496), [#221](https://github.com/pes2627q1-21-gei-upc/perseida/pull/221#issuecomment-7413501159), [#222](https://github.com/pes2627q1-21-gei-upc/perseida/pull/222#issuecomment-7413504632) i [#223](https://github.com/pes2627q1-21-gei-upc/perseida/pull/223#issuecomment-7413508021). També s'han aclarit la numeració ADR a [#220](https://github.com/pes2627q1-21-gei-upc/perseida/pull/220#issuecomment-7414949675) i la numeració ADR i la fallada de CI a [#223](https://github.com/pes2627q1-21-gei-upc/perseida/pull/223#issuecomment-7414949434). AlexGa03 i manelav han rebut una nova sol·licitud de review a les quatre PR. Les quatre branques s'han pujat amb `gh stack push`; no s'ha fet merge.

## Segona ronda de review (04/12/2026)

- **#221, límit USNO:** els adaptadors anual (`/year`) i local (`/date`) comparteixen el mateix `UsnoRateLimiter`, creat al `lifespan`: 30 peticions/minut, ràfega 5, per procés. Les respostes de cache no consumeixen tokens. El test de quota compartida i el test de burst/refill passen. La còpia híbrida en ca/es/en demana protecció en totes les fases parcials i anulars; només permet mirar sense protecció durant la totalitat dins la franja, quan la Lluna cobreix tota la cara brillant del Sol ([guia de seguretat de NASA](https://science.nasa.gov/eclipses/safety/)). La review independent va detectar i evitar la contradicció de dir «durant tot l'eclipsi» i després permetre mirar sense protecció.
- **Fixture USNO:** s'ha afegit la resposta real `Eclipse not visible from selected location.  Please try another location.` (amb els dos espais) a una fixture compartida per als tests unitari i Redis.
- **#223, focus de la ruta:** `useIsFocused` reinicia la clau només en tornar després d'un blur; el focus inicial i la sortida no remunten la pantalla. El test simula focus inicial, blur i refocus, i cobreix que la petició local no es repeteixi en el focus inicial.
- **TDD:** commits de test en vermell precedeixen les correccions de producció tant per al bucket/text segur com per al focus inicial.
- **Verificació local:** backend dirigit, 183 passats i 3 tests Redis omesos perquè `REDIS_HOST` no és present; Ruff i mypy nets. Frontend complet, 300 suites i 3729 tests passats (98,64 % sentències; 95,59 % branques; 99,26 % línies). Jest va avisar que va forçar la sortida d'un worker després de la suite; el codi d'eixida va ser 0. Per a Jest calgué definir `NODE_PATH` al directori hoist local perquè la instal·lació de Windows no resolia l'enllaç transitiu a `@babel/runtime`.
- **Criteri 11 / Taiga #833:** els tests de contrast cobreixen els quatre temes. La verificació manual de dispositius, TalkBack/VoiceOver, text ampliat i preferències continua pendent a #833, Sprint 3; TG-55 no s'ha de marcar Done fins a registrar-la. El connector de Taiga no ha permès recuperar el cos actual de #833 i l'enllaç web no s'ha pogut obrir; com que la nota prèvia ja registra #833, no s'ha creat una issue duplicada.
- **CI del push de codi:** #221 (backend, frontend, proxy, SonarCloud i Docker), #222 (frontend i SonarCloud; backend/proxy omesos pel filtre de canvis) i #223 (backend, frontend, SonarCloud i Docker) han acabat verds. A #222, el check `sonar` que apareixia en vermell era d'un workflow cancel·lat pel push successiu; el workflow nou de la mateixa branca ha acabat amb SonarCloud verd.
- **Respostes i nova review:** s'ha respost la segona ronda a [#221](https://github.com/pes2627q1-21-gei-upc/perseida/pull/221#issuecomment-7418673621) i [#223](https://github.com/pes2627q1-21-gei-upc/perseida/pull/223#issuecomment-7418678996). S'ha tornat a sol·licitar review a `xavipascual`, `saimonSaysClapYourHands`, `AlexGa03`, `manelav` i `raquelrubiosuarez` a les quatre PR. L'ADR-0043 ja s'ha pujat; queda pujar aquesta nota de sessió. No s'ha fet merge.

## Rebase per resoldre el squash merge (04/12/2026)

- `gh stack view --json` marcava `needsRebase: true` a la PR #220: `develop` havia avançat un commit, de `87dab37` a `bab4ef8` (TG-666, PR #218). Les PR apareixien individualment `CLEAN/MERGEABLE`, però la base de l'stack no estava actualitzada.
- `gh stack rebase` ha rebasat en cascada les quatre branques sobre `develop`. Els conflictes eren a `obsidian_vault/arquitectura/frontend.md`: al frontmatter, s'han conservat TG-666 i TG-55 i les fonts actualitzades; a l'únic hunk de contingut s'ha afegit la secció TG-55 que no existia a #222. No hi ha hagut conflictes de codi.
- Després del rebase, `gh stack view --json` mostra `needsRebase: false` per a totes quatre PR i les bases encadenades fins a `develop`.

## US de Taiga

- TG-55

## Rebase per resoldre el squash merge (05/12/2026)

- `develop` havia avançat fins a `6c531f3` (TG-740, #235) i `gh stack rebase` va donar conflictes a #221, #222 i #223 respecte de la base nova.
- `frontend/openapi/openapi.json` i `frontend/src/shared/api/schema.d.ts` (generats): s'ha pres la versió de `develop` i s'han regenerat amb `uv run python -m scripts.export_openapi` i `pnpm api:generate`, normalitzant els salts de línia a LF.
- `frontend/src/shared/i18n/locales.test.ts`: s'han conservat els dos tests (TG-78 i TG-55).
- Frontmatter de `api.md`, `frontend.md` i `model-de-domini.md`: s'han conservat les US i fonts de `develop` i s'hi ha afegit TG-55 amb el segment de font més recent (ADR-0043), a cada commit conflictiu de #223.
- Verificat: `test_openapi_copy`, `tsc` i els tests d'i18n a cada capa; jest i pytest unit a la capa superior. Només falla `test_tg70_c5_main_loads_the_file_in_one_transaction_and_disposes` (`DatabaseSettings` sense variables d'entorn locals); un test de `UserActions` fallava en la tanda completa i passa sol. No s'ha fet push.
