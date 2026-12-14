---
titol: "TG-866: mutants supervivents en moure el contingut de la fitxa"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Stryker local sobre el diff de TG-866"
fase: ci-mutants
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.test.tsx"
commit: "38d11b93"
llico: convencio
etiquetes: [error-testing, frontend, esdeveniments, mutants]
---

# TG-866: mutants supervivents en moure el contingut de la fitxa

## Símptoma

La primera execució de Stryker va donar un 60,61 % amb 33 mutants: 12 supervivents i un sense cobertura.

## Causa

En moure el títol i el contingut al `ScrollView`, el diff incloïa estils existents que Stryker mutava. A més, el test no comprovava que el focus del tancament desaparegués en perdre'l.

## Correcció i test de regressió

El commit `38d11b93` comprova els estils de la capçalera i els estats inicial, enfocat i desenfocat del tancament. La segona execució de Stryker detecta els 33 mutants: 100 %.

## Lliçó

Stryker també muta les línies mogudes o reindentades; cal comprovar els estils afectats i no limitar-se al recompte de mutants. La mateixa lliçó ja consta a [[2026-12-02-tg-671-stryker-per-sota-del-llindar]].
