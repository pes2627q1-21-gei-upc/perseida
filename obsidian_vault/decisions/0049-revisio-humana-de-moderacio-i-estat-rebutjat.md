---
titol: "ADR-0049 · Revisió humana de moderació i estat rebutjat"
tipus: adr
estat: proposada
data: "2026-12-12"
us: ["TG-812"]
font: "US TG-812 (#812), tasques #844–#848; decisions de la persona responsable (DoR i sessions 08/12/2026 i 11/12/2026)"
etiquetes: [adr, moderacio, domini, api, privacitat]
---

# ADR-0049 · Revisió humana de moderació i estat rebutjat

## Context

Amb [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]] (TG-81), el contingut marcat per la moderació automàtica queda en estat `in_review` i ocult als altres usuaris, però no existia ni l'estat final de rebuig ni cap mecanisme perquè una persona del rol `moderator` o `admin` el revisés i decidís publicar-lo o rebutjar-lo.

Calia definir el cicle de vida del contingut rebutjat, el model de dades de la revisió, la gestió de revisions obsoletes per edició o esborrat concurrents, i l'accés del personal moderador als missatges directes marcats.

## Decisió

1. **Estat `rejected` i rebuig definitiu:** s'afegeix `ModerationStatus.REJECTED` i `ReviewDecision` (`approve`, `reject`). El rebuig és definitiu i sense apel·lació:
   - Una publicació amb `moderation_status = 'rejected'` no es mostra mai als altres i no es pot tornar a editar (`Post.submit_edit` llança `409 POST_REJECTED` abans de validar el text); només es pot esborrar.
   - En una edició d'una publicació ja aprovada, `pending_revision_status` passa a `rejected` (visible només per a l'autora), mantenint l'última versió aprovada pública i permetent que l'autora torni a editar.
   - Un missatge de xat d'esdeveniment o xat directe `rejected` només el veu l'autora.
2. **Registre genèric `moderation_review`:** una fila per `(content_type, content_id, version)` que entra a revisió, sense clau forana al contingut (igual que `moderation_queue`; només `resolved_by` apunta a `users`), amb `category` nul·lable sense límit de longitud i `flagged_at` explícit sense valor per defecte a la BD. Els checks de BD garanteixen `version >= 1` i que `decision` i `resolved_at` són nuls o no nuls alhora.
3. **Revisions obsoletes i concurrència:** la cua (`GET /api/admin/moderation-reviews`) filtra per versió actual i estat `in_review` amb una sola consulta `union_all` ordenada per `(flagged_at, id)` ascendent i paginada per cursor enter opac. En resoldre (`PATCH /api/admin/moderation-reviews/{review_id}`), es bloqueja la fila de `moderation_review` (`FOR UPDATE`) i després el contingut; si no existeix torna `404 MODERATION_REVIEW_NOT_FOUND`, i si ja està resolta, esborrada o editada (`version` diferent) torna `409 MODERATION_REVIEW_CONFLICT` sense difondre res.
4. **Accés a missatges directes marcats (H2):** es manté el principi que el personal moderador pot llegir el contingut marcat per la moderació automàtica, **inclosos els missatges directes**; la política de privacitat (`privacy.html`) ho explicita en català, castellà i anglès.
5. **Sense termini màxim de revisió:** no es fixa cap SLA ni expiració automàtica per a les revisions pendents (límit conegut assumit).
6. **Abast de continguts i imatges:** la cua humana cobreix `chat_message`, `direct_message` i `post` (noves i edicions), modelats amb `ReviewableKind` a l'API (`content_type=story` retorna `422 VALIDATION_ERROR`). Les publicacions de 24 h (`story`, TG-68) i la revisió dedicada d'imatges com a tipus propi queden fora d'aquesta US (`SqlModeratedStories.apply` accepta `category: str | None = None` per compatibilitat amb el port). Tanmateix, com que el worker modera text i imatge d'una publicació nova (`SqlModeratedPosts.load`), `ModerationReviewResponse` exposa `image_url` (i `ModerationRow` la mostra) per a les publicacions noves amb imatge, de manera que el moderador mai no aprova a cegues una imatge marcada; en una edició (que només canvia el text) o als xats, `image_url` és `null`.

## Conseqüències

### Positives

- El contingut legítim marcat com a fals positiu es pot aprovar i difondre (inclosa la reobertura d'outbox en xat directe respectant bloquejos i `hidden_at`) i el contingut inadequat queda blocat definitivament.
- El bloqueig pessimista sobre la revisió i el contingut evita resolucions dobles o sobre versions antigues.
- Els logs d'aplicació només registren identificadors i decisió, mai el text del contingut ni traces.

### Negatives (assumides)

- Sense termini màxim de revisió, un contingut marcat pot romandre en `in_review` indefinidament si no hi ha moderadors actius.
- L'absència de FK sobre `content_id` implica que el filtrat de contingut esborrat depèn de la consulta de la cua i de la comprovació en resoldre.
- Els missatges directes marcats són llegibles pel personal moderador (H2), assumit explícitament a `privacy.html`.

## Alternatives descartades

- **Apel·lació o reedició d'una publicació rebutjada:** descartada per la persona responsable per simplicitat i per evitar bucles de moderació sobre contingut ja refusat.
- **Taules de revisió per mòdul o FK polimòrfica:** descartat per coherència amb `moderation_queue` ([[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]) i per poder ordenar i paginar tota la cua amb un sol cursor.
- **Expiració automàtica de revisions antigues:** descartada; sense termini fixat en aquesta iteració.

## US de Taiga relacionades

- TG-812 (tasques #844–#848)
- TG-81, TG-80, TG-68

## Enllaços

- [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]
- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]]
- [[0034-outbox-xat-directe]]
- [[model-de-domini]]
- [[moderation]]
- [[api]]
- [[frontend]]
