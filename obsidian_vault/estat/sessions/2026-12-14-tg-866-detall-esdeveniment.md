---
titol: "Sessió TG-866: detall d'esdeveniment"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-866"]
font: "Implementació i verificació local de TG-866"
etiquetes: [frontend, esdeveniments, accessibilitat]
---

# Sessió 2026-12-14 · Detall d'esdeveniment

## Objectiu

Millorar el desplaçament, l'amplada i la identificació de les accions del detall compartit per l'agenda i el mapa.

## Què s'ha fet

- S'ha eliminat el contenidor de l'agenda que impedia limitar l'alçada del panell lateral i s'ha fet adaptable l'amplada.
- S'han reforçat visualment les accions i el focus, i el títol i els avisos formen part del contingut desplaçable. La revisió independent ha comprovat l'ordre de focus.
- Els tests de regressió s'han registrat abans de les correccions; vegeu [[2026-12-14-tg-866-long-press-fake-timer-timeout]].
- A web s'ha obert el panell en mides ampla i estreta i s'ha comprovat Escape. Al Pixel s'ha arribat al final del detall des de l'agenda i el mapa amb una APK de prova aïllada. S'ha restaurat l'ajust de pantalla i s'ha bloquejat el dispositiu.
- En una segona prova al Pixel s'ha identificat la pèrdua d'estils funcionals de `Pressable` amb NativeWind en producció. La superfície interior ha recuperat les vores i el fons, i el botó de sortides ha navegat correctament; s'ha aplicat el mateix patró al tancament.

## Decisions preses

No s'ha pres cap decisió arquitectònica nova. La persona responsable ha confirmat que la demo es farà amb Android i web; verificar iOS queda com a seguiment posterior i no és necessari per a aquesta demo.

## Canvis al vault

- [[2026-12-14-tg-866-long-press-fake-timer-timeout]]
- [[2026-12-14-tg-866-mutants-estils-fitxa]]
- [[2026-12-14-tg-866-accions-android-sense-vora]]
- [[2026-12-14-tg-866-sonar-default-inabastable]]
- [[2026-12-14-tg-866-resolucio-babel-local]]

## Pendent / següents passos

- [x] Verificar l'APK final al Pixel: botons visibles i tancament des de la vora de l'àrea tàctil.
- [x] Confirmar la CI i el Quality Gate de la PR.
- [ ] Seguiment posterior: verificar iOS quan hi hagi un dispositiu disponible; no s'ha comprovat en aquesta sessió.
- [ ] Revisió i aprovació humanes abans de fusionar; no moure la història a Done abans de la fusió.

## US de Taiga

- TG-866 (tasques TG-884 a TG-887).
