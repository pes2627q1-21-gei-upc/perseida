---
titol: "TG-866: Jest no trobava Babel runtime a la instal·lació local"
tipus: error-testing
estat: obert
data: "2026-12-14"
us: ["TG-866"]
font: "Execució local de tests durant la correcció Android"
fase: roig-inesperat
capa: frontend
regressio: "Execució local de Jest amb les dependències del lockfile"
commit: ""
llico: cap
etiquetes: [error-testing, frontend, dependències]
---

# TG-866: Jest no trobava Babel runtime a la instal·lació local

## Símptoma

Jest fallava abans de carregar els tests perquè no resolia `@babel/runtime/helpers/interopRequireDefault`. El paquet fixat existia a la botiga local de pnpm.

## Causa

La resolució del paquet des del workspace local era incompleta. La reinstal·lació normal indicava que el lockfile estava al dia; un intent de reinstal·lació forçada sense xarxa va fallar per accés denegat a un fitxer de la botiga. No s'ha identificat la causa de l'error de permisos.

## Correcció i test de regressió

Com a solució temporal, les proves locals han definit `NODE_PATH` apuntant al paquet existent a `node_modules/.pnpm`, sense canviar les dependències ni el lockfile. Les suites afectades passen amb aquesta configuració; queda pendent reparar la instal·lació local i executar-les sense aquest ajust.

## Lliçó

Un error de resolució abans de les assercions no és un test en vermell vàlid; cal resoldre l'entorn i repetir-lo abans de comitar el test.
