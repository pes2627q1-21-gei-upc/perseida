---
titol: "TG-66: el contracte de la PR 3 suposava un sistema de toasts compartit que no existeix"
tipus: error-testing
estat: corregit
data: "2026-12-04"
us: ["TG-66"]
font: "informe de qa-tester en escriure els tests en vermell de la PR 3 (tasca #791), 04/12/2026"
fase: roig-inesperat
capa: frontend
regressio: "frontend/src/shared/ui/Toast.test.tsx, src/features/navigation/__tests__/toastLayout.test.tsx"
commit: "f24082fb, 60b29e6c"
llico: cap
etiquetes: [error-testing]
---

# El contracte suposava un toast compartit que no existeix

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El contracte de la PR 3 deia que l'avís «Desat…» es mostraria «amb el sistema de toasts que ja existeix». En escriure els tests, qa-tester no el va trobar enlloc: cada pantalla pinta el seu propi `role="alert"`.

## Causa

L'agent principal va escriure el pla suposant que hi havia un component compartit, i no ho va comprovar al codi. La skill `gestio-errors` parla de toasts, però el repo encara no en té cap.

## Correcció

Raquel va triar un toast global nou a `shared/ui` (`showToast` i `ToastHost`): vidre a baix, 4 s, `CloudCheck` i regió viva. Primer va el test (`f24082fb`) i després el codi (`60b29e6c`).

## Test de regressió

`Toast.test.tsx` i `toastLayout.test.tsx`.

## Lliçó

És la primera vegada, i no es canvia cap skill. Si es repeteix, cal afegir a `implementar-us` que, abans d'escriure el contracte, s'ha de fer un `Grep` de qualsevol component o servei que es doni per existent.
