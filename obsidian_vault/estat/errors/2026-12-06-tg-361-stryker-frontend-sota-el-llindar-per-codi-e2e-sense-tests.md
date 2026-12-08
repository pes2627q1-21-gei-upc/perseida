---
titol: "TG-361 · Stryker del frontend per sota del llindar: codi E2E amb tests febles"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Job `frontend` de la CI de la PR #258 (Stryker, puntuació 40,77 % amb llindar 70 %)"
fase: ci-mutants
capa: frontend
regressio: "SuspendDialog.web.test.tsx, LoginScreen.test.tsx (bloc «E2E build login»), e2eSignIn.test.ts, HomeOutingsLink.test.tsx, ApodMedia.test.tsx"
commit: "8a3dc377, 27f19948, 7e98da54, cba4ef20, 766c64ac (tests)"
llico: skill
etiquetes: [error-testing, e2e, mutation, frontend]
---

# Stryker del frontend per sota del llindar: codi E2E amb tests febles

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El job `frontend` de la PR #258 va fallar a l'etapa de mutació: puntuació 40,77 % sota el llindar de 70 %. Lint, tipus i Jest eren verds, amb la cobertura global per sobre del llindar.

## Causa

La PR no només afegia `testID`: portava lògica nova amb poc test. Stryker només muta les línies afegides o canviades, així que aquestes pesaven molt:

- el *focus trap* web de `SuspendDialog` (uns 52 mutants sense cobertura, perquè cap test el disparava);
- el gestor del botó de login E2E (`login.tsx`), amb l'estat pendent i el missatge d'error;
- l'`AppError` de `e2eSignIn`, que els tests només comprovaven pel nom;
- els enllaços del Home al quiz i a l'APOD (etiqueta i ruta);
- la branca de la imatge APOD empaquetada i les condicions de `Image.getSize`.

Una cobertura de línia alta no avisa d'això: les línies s'executaven però no s'afirmava el seu comportament.

## Correcció

Tests nous, sense tocar el codi de producció: 15 per al *focus trap* (Escape, Tab i Shift+Tab, focus fora del diàleg, sense control, neteja en desmuntar), 4 per al botó de login, assercions exactes de l'`AppError`, pulsacions del Home amb etiqueta i ruta, i totes les condicions de la imatge E2E.

## Test de regressió

Una execució local de Stryker restringida a les línies canviades d'aquests fitxers va donar 99,13 % (un mutant de `ApodMedia` supervivent). **No** s'ha repetit el càlcul exacte de la CI sobre tot el diff: la comprovació definitiva és la CI de la PR.

## Lliçó

Quan una PR afegeix lògica condicional (no només atributs), escriure els tests **abans** i mesurar els mutants del diff en local amb `--mutate` sobre aquestes línies abans de pujar-la. Una nota: amb `--mutate` repetit només s'aplica l'últim; cal passar la llista separada per comes.

Aplicada a la skill `testing-mutation` (secció «Frontend en PR apilades»).
