---
titol: "Compartir una insígnia fallava al web sense menú de compartir"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-930"]
font: "Prova manual de la US #861"
fase: prova-manual
capa: frontend
regressio: "frontend/src/features/achievements/share/shareAchievement.test.ts::TG-930 the browser without a share menu (navigator.share)"
commit:
llico: cap
etiquetes: [error-testing, fites]
---

# Compartir una insígnia fallava al web sense menú de compartir

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Al web d'escriptori, el botó de compartir d'una insígnia no feia res útil: sortia l'error de compartir. No s'ha provat en un mòbil.

## Causa

`Share.share` de React Native Web només funciona amb `navigator.share`, que molts navegadors d'escriptori no tenen: rebutja amb «Share is not supported in this browser» i l'app ho convertia en `SHARE_FAILED`. El vault ho recollia com a límit conegut, sense alternativa.

## Correcció

`shareAchievement` copia el text al porta-retalls quan falla el menú, retorna `'copied'` i el diàleg ho avisa amb un missatge d'estat. Si no hi ha porta-retalls, continua sent `SHARE_FAILED`. Una còpia no compta com a compartició.

## Test de regressió

`frontend/src/features/achievements/share/shareAchievement.test.ts` (bloc «TG-930 the browser without a share menu») i `AchievementDialog.test.tsx::TG-930 when the text was only copied`.

## Lliçó

Cap canvi de skill ni de convenció: cas aïllat. Un «límit conegut» que s'anota al vault és candidat a subtasca, no a quedar-se així.
