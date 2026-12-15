---
titol: "Les targetes de la fitxa tècnica tallaven una paraula llarga sense espais"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-942"]
font: "Prova manual de la issue #942 (captura al web, 455 px d'ample)"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/events/components/details/InstrumentCard.test.tsx::lets a long word with no spaces break instead of being cut by the card"
commit:
llico: cap
etiquetes: [error-testing, frontend, layout]
---

# Les targetes de la fitxa tècnica tallaven una paraula llarga sense espais

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

A la fitxa d'un esdeveniment, el «Tipus de missió» «Government/Top Secret» es veia tallat a la targeta («Government/To…»).

## Causa

`InstrumentCard` té el cos amb `flex: 1` però sense `minWidth: 0`. Al web, una cel·la flex no es pot fer més estreta que el seu contingut més llarg. «Government/Top» no té espais, no trencava, i el `overflow: hidden` de `FlatGlass` el tallava.

## Correcció

Al cos de la targeta, `minWidth: 0`, i `wordBreak: 'break-word'` al text de la lectura. A més, el títol de la pantalla passa a «Detalls de l'esdeveniment» i hi ha un subtítol que explica què és (clau `events.details.subtitle`).

## Test de regressió

`InstrumentCard.test.tsx`: el text de la lectura porta `wordBreak: 'break-word'` i el cos `minWidth: 0`. `EventDetailsScreen.test.tsx`: es mostra el subtítol i el títol nou.

## Lliçó

Cap canvi de skill ni de convenció: ja hi ha el precedent de `minWidth: 0` a `UsersScreen`. Test de jest no mesura el layout; el test comprova l'estil, que és el contracte.
