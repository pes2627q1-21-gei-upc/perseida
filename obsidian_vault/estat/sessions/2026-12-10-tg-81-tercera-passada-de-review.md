---
titol: "TG-81: tercera passada de review i rebase sobre develop amb TG-62 i TG-741"
tipus: sessio
estat: vigent
data: "2026-12-10"
us: ["TG-81"]
font: "US TG-81; reviews de les PR #255, #263 i #266 (09/12 i 10/12/2026); decisions de la persona responsable (10/12/2026); rebase de l'stack sobre develop amb TG-62 i TG-741"
etiquetes: [sessio, moderacio, review, gitflow]
---

# Sessió 10/12/2026 · TG-81, tercera passada de review i rebase sobre develop

## Objectiu

Atendre les reviews noves de les capes 1/8, 2/8 i 3/8 i posar tot l'stack al dia amb `develop`, que ja inclou TG-62 i TG-741.

## Què s'ha fet

- **1/8 (#255):** les notes d'error apunten a commits de la branca i el rebuig surt dels punts pendents de [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]].
- **2/8 (#263):** la migració `a3f1c9d2b845` penja ara de la de la imatge de les denúncies de TG-741 (`a4d81c6e7f20`), l'últim cap de `develop`; així l'stack té un sol cap d'Alembic.
- **3/8 (#266):** els tests de rollback de l'encuament es parteixen per mòdul i passen davant del seu `feat:`. S'havien escrit després; el vermell s'ha comprovat a posteriori amb un stub que confirma el contingut abans d'encuar. L'OpenAPI del `PATCH` de publicacions diu que el text nou queda pendent de moderació.
- **8/8 (#275):** [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]] recull el risc del downgrade. L'ADR passa de 0047 a 0048 perquè TG-62 ja ocupa la 0047 ([[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]]). Els SHA de les notes segueixen la història nova.
- **Conflictes amb `develop`:** els imports del repositori de directes (3/8 i 5/8), i les seccions de TG-62 i TG-81 a [[frontend]] i [[00-index]]; amb TG-741, la fila de les denúncies de [[api]] i l'`insert_post` dels tests de denúncies (imatge i estat de moderació). S'han conservat les dues bandes.

## Decisions preses

De la persona responsable (10/12/2026):

- `Post.edit()` no es bloqueja a les capes 1/8 i 2/8: l'stack es fusiona sencer d'un cop, sense cap release entremig.
- El downgrade que reaprova és un risc acceptat ([[0048-cua-persistent-de-moderacio-amb-un-sol-worker]]).
- Els tests de rollback es reordenen a l'historial, dient obertament que es van escriure després.

## Canvis al vault

- [[0041-moderacio-local-asincrona-amb-singguard-i-falconsai]] i [[0048-cua-persistent-de-moderacio-amb-un-sol-worker]].
- Notes d'error i sessions de TG-81 (SHA) i [[00-index]].

## Pendent / següents passos

- [x] Pujar els vuit refs i publicar les respostes i les descripcions de les PR.
- [ ] Rebasar l'stack de TG-812 sobre la nova punta de la 8/8; la seva ADR i les seves notes han de seguir el número 0048 i els SHA nous.
- [ ] Els SHA de les branques no arribaran a `develop`, que es fusiona amb squash: els camps `commit:` hi quedaran com a referència històrica de la PR.

## US de Taiga

- TG-81
