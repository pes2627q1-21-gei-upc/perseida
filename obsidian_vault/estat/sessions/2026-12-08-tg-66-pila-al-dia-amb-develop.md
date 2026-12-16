---
titol: "TG-66: pila al dia amb develop"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-66"]
font: "PR #238, #239, #240, #248, #249 i #250; CI del 05/12/2026"
etiquetes: [sessio, offline, git]
---

# Sessió 2026-12-08 · TG-66: pila al dia amb develop

## Objectiu

Posar la pila de la cua offline al dia amb `develop` i arreglar la CI.

## Què s'ha fet

- Fusionat `develop` a la capa 1 i cada capa a la següent, amb commits de fusió (sense reescriure l'historial pujat).
- La migració `f3c6a9d2e481` de TG-66 continua ara la de `image_path` (`f1a96c3d2b40`); s'ha tret la revisió de fusió d'Alembic.
- Adaptades les publicacions a les imatges (TG-96) i a la moderació (TG-740): un esborrat obsolet no toca la imatge, un reenviament no deixa fitxers orfes i el formulari *multipart* accepta `client_id`.
- Tret del test de textos del xat la clau `message.uncertain`, que ja no existeix.

> [!warning] Bases de dades locals
> Una base de dades que ja havia aplicat la migració de TG-66 abans d'aquest canvi té un esquema que Alembic dona per complet sense ser-ho. Cal tornar-la a crear.

## Decisions preses

- Les publicacions amb foto no passen per la cua offline, que només desa JSON. Vegeu [[frontend#Mode offline]].

## Canvis al vault

- [[frontend]], [[api]], [[model-de-domini]], [[postgres]], [[nginx-proxy-manager]]

## Pendent / següents passos

- [ ] Comprovar la CI de les sis PR.
- [ ] Revisar la decisió sobre les publicacions amb foto.
- [ ] Si una edició arriba entre la comprovació i el `DELETE` d'una publicació, la imatge s'esborra i la publicació es manté. La finestra és molt curta.

## US de Taiga

- TG-66
