---
titol: "TG-62: «l'última guanya» fallava amb la cua i l'enviament directe barrejats"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-62"]
font: "Revisió de la PR #289 (10/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/follows/hooks/useFollowState.test.tsx"
commit: "0de0f2b3e, e5b8afe6f i la correcció de la revisió"
llico: convencio
etiquetes: [error-testing]
---

# TG-62: «l'última guanya» fallava amb la cua i l'enviament directe barrejats

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Amb una fila `follow.set` ja intentada a la cua, un toc nou s'enviava directament al servidor i podia arribar abans que l'antiga: l'estat final del servidor no era el de l'últim toc.

## Causa

Es barrejaven dos camins d'escriptura (cua i enviament directe) sobre el mateix recurs, i el segon no respectava l'ordre del primer.

## Correcció

Si hi ha una fila `follow.set` no fallida, la nova s'encua sempre amb `supersede`; el `drain` directe només s'usa si la fila ja s'ha intentat. La lectura d'ids se superposa amb les files en espera (`followOverlay`).

## Test de regressió

frontend/src/features/follows/hooks/useFollowState.test.tsx

## Lliçó

Un recurs amb cua d'escriptures té un únic camí d'entrada: o tot passa per la cua o no hi passa res. Un test amb una fila intentada i un toc nou ha de comprovar l'ordre d'arribada. Vegeu [[0047-seguiment-d-usuaris-escriptures-substituibles-i-conjunt-persistent]].
