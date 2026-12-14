---
titol: "TG-866: les accions del detall semblen text pla al Pixel"
tipus: error-testing
estat: obert
data: "2026-12-14"
us: ["TG-866"]
font: "Prova manual al Pixel amb APK E2E local"
fase: prova-manual
capa: frontend
regressio: "Pendent: comprovació visual en dispositiu Android"
commit: ""
llico: cap
etiquetes: [error-testing, frontend, esdeveniments, android, accessibilitat]
---

# TG-866: les accions del detall semblen text pla al Pixel

## Símptoma

En una APK E2E local instal·lada al Pixel, «Afegeix al calendari» i «Sortides d'aquest esdeveniment» es veuen com a text pla, sense una vora perceptible. El detall es pot desplaçar fins al final des de l'agenda i des del mapa.

## Causa

Pendent d'identificar. El mapa de fonts generat durant la compilació conté la variant `emphasized` al codi del component i als punts d'ús. Els tests Jest comproven les propietats declarades, però no el resultat de pintura natiu. Una revisió independent ha assenyalat que el fons translúcid es pot confondre amb el panell sòlid, sense que això expliqui per si sol la manca de vora.

## Correcció i test de regressió

Pendents. Cal reproduir-ho, identificar la causa i verificar en Android el resultat visual, el contrast, el focus i les àrees tàctils abans de donar per complet el criteri.

## Lliçó

Els estils declarats en tests de components no demostren que un control sigui visualment identificable en un dispositiu real.
