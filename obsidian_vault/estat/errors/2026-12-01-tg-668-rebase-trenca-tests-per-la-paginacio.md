---
titol: "TG-668: el rebase sobre develop va trencar tests pel canvi de contracte de la paginació de sortides"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-668", "TG-644"]
font: "Execució dels tests després de rebasar la pila sobre develop, 01/12/2026; sessió [[2026-12-01-tg-669-tg-668-perfil-public-i-xat-de-sortida]]"
fase: roig-inesperat
capa: backend, frontend
regressio: "backend/tests/integration/test_outings_api.py i frontend/src/features/chat/components/ChatRoomsScreen.test.tsx"
commit: "fba9b60b, 2a8a8d12, b730c39c"
llico: cap
etiquetes: [error-testing]
---

# TG-668: el rebase sobre develop va trencar tests pel canvi de contracte de la paginació de sortides

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Després de rebasar la pila de TG-668 sobre `develop`, van fallar tests que abans passaven: el de `is_participant` d'integració i els de la llista de xats del frontend. Eren en vermell per un motiu no previst.

## Causa

`develop` havia portat la paginació de sortides (TG-644, [[2026-12-01-tg-644-paginacio-sortides]]): `GET /api/outings` torna una pàgina `{outings, next_cursor}` i `useOutings` és un `useInfiniteQuery`. El codi de TG-668 i els seus tests suposaven una llista plana. A més de tests, la llista de xats havia d'aplanar i encadenar les pàgines per no perdre sortides.

## Correcció

- Backend: el test de `is_participant` llegeix la llista com a pàgina.
- Frontend: els tests de la llista de xats llegeixen les sortides paginades, i `ChatRoomsScreen` aplana i encadena les pàgines.

## Test de regressió

`backend/tests/integration/test_outings_api.py` (llista com a pàgina) i `frontend/src/features/chat/components/ChatRoomsScreen.test.tsx` (sortides paginades).

## Lliçó

Després de rebasar una pila, **tornar a executar tots els tests** (backend i frontend), no només els de la branca: un canvi de contracte d'una altra US apareix als tests i al codi que en depenen. Cas puntual de la pila; no cal canviar cap skill (`llico: cap`).
