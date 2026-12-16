---
titol: "TG-812: estat rebutjat, resolució de la revisió al domini i registre de revisió (1/5)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-812"]
font: "US TG-812, tasca #844; branca feature/TG-812-moderation-review-domain, apilada sobre feature/TG-81-moderation-docs (PR #275)"
etiquetes: [sessio, moderacio, backend]
---

# Sessió 08/12/2026 · TG-812, domini i registre de revisió (1/5)

## Objectiu

Primera de les cinc tasques de TG-812 (revisió humana del contingut marcat per la moderació automàtica): només domini i persistència. Estat `rejected`, resolució d'una revisió al domini, la categoria del worker i el registre `moderation_review`. No hi ha endpoint ni UI: el codi queda provat però encara no connectat, i el connecta la 2/5.

## Què s'ha fet

Quatre cicles TDD, cada `test:` abans del seu `feat:` o `fix:`:

- **A. Domini** (`a5e055ee`, `b0879714`):
  - `ModerationStatus.REJECTED` i `ReviewDecision` (`approve`, `reject`);
  - `ModerationStatus.reviewed(decision)`: només `in_review` passa a `approved` o `rejected`; la resta dona `ConflictError` amb el codi `MODERATION_REVIEW_CONFLICT`;
  - `Post.resolve_review(version, decision, now)`, també per a una revisió pendent d'una publicació aprovada;
  - `Post.submit_edit` d'una publicació `rejected` dona `POST_REJECTED` (409), abans de validar el text;
  - els dos codis al catàleg d'errors (ca/es/en) i l'OpenAPI regenerada.
- **B. Worker** (`3c083238`, `ec418e33`): el worker passa la categoria del text marcat en aplicar el veredicte (nul·la si no la dona el text); `ModeratedContent.apply` accepta `category`.
- **C. Persistència** (`94648e4f`, `dc565ccb`):
  - migració `c5e8a1f3d927`: `rejected` als checks de `posts`, `chat_messages`, `direct_messages` i de la revisió de la publicació; taula `moderation_review`; backfill del contingut que ja era `in_review`; el downgrade torna `rejected` a `in_review`;
  - l'`apply` dels adaptadors de contingut (`SqlModeratedPosts` i `SqlModeratedMessages`) obre la revisió en la mateixa transacció, només si la versió esperada coincideix i el contingut queda `in_review`;
  - `PostRevisionResponse.status` admet `rejected`; OpenAPI regenerada.
- **Aïllament** (`81b94e0b`): `moderation_review` a `COUNTS` de `backend/tests/integration/isolation.py` i helper `reviewed_rows_removed()` a les fixtures que hi escriuen.
- **D. Correccions de la review** (`a53774a6`, `c735cfd4`):
  - checks `ck_moderation_review_decision_pair` i `ck_moderation_review_version` a la migració `c5e8a1f3d927` i a `infrastructure/persistence/moderation_review.py`;
  - `Post.awaiting_review` al domini, en lloc de la regla a la infraestructura;
  - docstring del port i àlies unificats;
  - 409 `POST_REJECTED` documentat a `PATCH /posts/{id}`, amb l'OpenAPI regenerada.
- **Test de la review** (`fd45cba2`): el test de valors de `decision` ja no xoca també amb el check de parella decisió/data. Sense el check de valors, el test nou falla i el vell passava.
- **Notes d'error** (`c1e61e3d`): les tres de [[#Errors]].

El 10/12/2026 la branca es va rebasar sobre la pila rebasada de TG-81 (base `244eb43a`): la taula de revisió va passar a `infrastructure/persistence/moderation_review.py`, el 409 de `PATCH /api/posts/{id}` documenta `STALE_WRITE` i `POST_REJECTED`, i els SHA d'aquesta nota són els rebasats.

Després d'aquell rebase, `tsc` fallava perquè el client no coneixia `rejected`. Cicle TDD al frontend (`78a3c99a`, `0a723109`):

- `rejected` a `STATUSES` (`src/shared/moderation/moderationStatus.ts`), que `tsc` no detectava, i a `PROGRESS` (`chatCache.ts`), final com `approved`;
- `ModerationNote` mostra «Rebutjat» amb la icona `Prohibit`, el lector de pantalla hi afegeix «Només tu el veus» i el rebuig en pantalla s'anuncia;
- els tests de TG-81 que feien servir `rejected` com a estat desconegut ara fan servir `archived`.

Verificat: 5751 tests del frontend verds, `tsc`, lint i Prettier nets, i mutation score del 100 % (25/25) sobre les línies canviades.

## Decisions preses

Les ha preses la persona responsable (DoR i pla de la tasca #844, i reviews):

- **Rebuig:** definitiu; la publicació rebutjada no es pot editar, només esborrar; l'autora el veu com a rebutjat; sense apel·lació.
- **Revisió rebutjada d'una publicació:** passa a `rejected`, només per a l'autora, fins que torna a editar.
- **Dades:** taula genèrica `moderation_review`, una fila per versió que entra en revisió, sense FK al contingut (com `moderation_queue`); `category` sense límit de longitud; el backfill fa servir `posts.version` i `posts.created_at` (també per a la revisió), i versió 1 i `sent_at` per als missatges.
- **Nota d'un contingut rebutjat (10/12/2026):** «Rebutjat» / «Rechazado» / «Rejected»; per al lector de pantalla, a més, «Només tu el veus» / «Solo tú lo ves» / «Only you can see it»; s'anuncia quan passa en pantalla.
- **Termini de revisió:** cap; es documenta com a límit conegut a la 5/5.
- **H2:** es manté i es documenta a la 5/5.
- **Missatges directes:** els moderadors llegeixen els DM marcats; `privacy.html` ho dirà a la 5/5.
- **Errors:** `MODERATION_REVIEW_CONFLICT` a `domain/shared/moderation.py` i `POST_REJECTED` a `domain/posts/errors.py`, amb els textos ca/es/en aprovats.
- **Aïllament:** `moderation_review` a `COUNTS` en un `test:` posterior al `feat:` del cicle C, perquè afegir-ho abans trencava tots els mòduls d'integració.
- **Review:** cicle D dins aquesta tasca (checks, `Post.awaiting_review`, docstring i àlies, 409 documentat). Les revisions obsoletes (d'una versió antiga o de contingut esborrat) es filtren a la cua de la 2/5. `flagged_at` sense default s'anota a l'ADR de la 5/5.
- **Mutants:** els 15 supervivents es documenten a la PR com a equivalents, perquè el contracte és el `code` de l'error i no el missatge.
- **ADR:** una ADR nova a la 5/5; en aquesta tasca no es toquen ADR ni notes d'arquitectura.

## Verificació

El 11/12/2026 la branca es va rebasar sobre `develop` (`2f9dbd93`, amb TG-68 ja fusionat) i es va encadenar `c5e8a1f3d927` després de `a7c41e9b3d52` (`d4c87c87`, `a52cc0b7`).

DoD a `c735cfd4` contra `feature/TG-81-moderation-docs`:

- Suite sencera del backend amb `-n 4`: 5981 verds, cap fallada.
- Cobertura global 99,54 %; `diff-cover` 100 % (80 línies).
- `mutmut` sobre els fitxers de domini canviats: 87,90 % (109/124). Els 15 supervivents només canvien el missatge dels tres `ConflictError` nous. `mutmut` no genera mutants per a la `@property` `awaiting_review`, que només cobreix la cobertura.
- Una sola head d'Alembic (`c5e8a1f3d927`); `mypy`, `ruff`, `ruff format --check` i `lint-imports` nets; `tsc` del frontend net.
- Les bases de dades dels workers i `perseida` en `a3f1c9d2b845` en acabar.
- Després, el test de la review (`fd45cba2`): `test_moderation_review_migration.py` amb `-n 2`, 65 verds.

## Review

`reviewer-arquitectura`, dues vegades (a `81b94e0b` i després del cicle D): cap troballa crítica ni alta. Les mitjanes de la primera es van resoldre al cicle D. A la segona:

- **Mitjana:** el test de valors de `decision` no aïllava el check; corregit a `fd45cba2`.
- **Baixa:** `awaiting_review` repeteix la forma de `awaiting_verdict`; sense canvis.
- **Baixa:** el test de comportament del 409 de `PATCH /posts/{id}` a una publicació `rejected` ja passava en vermell; és de caracterització (el vermell del cicle D era el de l'OpenAPI).

## Errors

- [[2026-12-08-tg-812-enum-nou-trencava-tests-openapi]]
- [[2026-12-08-tg-812-revisions-sense-netejar-als-tests]]
- [[2026-12-08-tg-812-integracio-sense-xdist-a-la-bd-principal]]

La lliçó de l'últim (integració sempre amb `-n`) queda, de moment, només a la nota; vegeu [[testing#Ordre aleatori i paral·lelisme (TG-362)]].

## Canvis al vault

- Les tres notes d'error de [[#Errors]].
- Aquesta sessió.

## Pendent / següents passos

- [ ] Obrir la PR (draft, base `feature/TG-81-moderation-docs`, posició 9 de la pila, sobre #275) i review d'una altra persona.
- [ ] 2/5: API de la cua i resolució; la cua filtra per versió actual i `in_review`, i resoldre una revisió obsoleta dona `MODERATION_REVIEW_CONFLICT`.
- [ ] 3/5–4/5: la publicació rebutjada no ofereix editar-la a l'app; cua del panell.
- [ ] 5/5: ADR nova (H2, sense termini, `flagged_at` explícit sense default, revisions obsoletes), vault i `privacy.html`.
- [ ] Producció no activa la moderació fins que acabi la US.

## US de Taiga

- TG-812
