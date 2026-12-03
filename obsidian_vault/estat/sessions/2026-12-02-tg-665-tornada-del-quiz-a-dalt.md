---
titol: "Sessió 2026-12-02: el botó de tornada del quiz, a dalt (issue #665)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-665"]
font: "Taiga: issue #665 (30/11/2026), reassignada de Xavi a Manel el 02/12/2026; codi a frontend/src/features/quiz/components/"
etiquetes: [sessio, sprint-3, quiz, frontend, navegacio]
---

# Sessió 2026-12-02 · El botó de tornada del quiz, a dalt (issue #665)

## Objectiu

Resoldre la issue #665 de Taiga: al quiz diari, el botó per tornar era al final del contingut, mentre que a la resta de pantalles amb botó de tornada (mapa, APOD) és a dalt, a la `TopBar`. Els estats de càrrega i d'error no en tenien.

## Què s'ha fet

- `QuizScreen` posa la `TopBar` («Pregunta del dia», botó «Torna») primer a l'arbre, en tots els estats: pregunta, resultat, càrrega i error. La lògica de tornada no canvia (`router.back()`, o `replace('/')` si no hi ha on tornar).
- `QuizPage` comença sota la barra (`topInset`, com `ApodView`) i el títol és opcional: la pregunta no el repeteix i el resultat manté «L'has encertada!» / «No l'has encertada».
- Fora el `QuietButton` «Torna a l'inici» de les dues vistes i la clau `quiz.backHome` dels tres idiomes, que ja no feia servir ningú.
- Tests: tornada des del resultat, des de la pregunta, sense historial, en carregar i amb error; cap botó al final; un sol títol i la barra abans de la pregunta a l'ordre de lectura.
- Mutation testing: la primera passada de Stryker va donar un 37,5 % (cap test comprovava on comença el contingut sota la barra). Amb els tests de `paddingTop` (barra, zona segura i resultat) i del color de la capçalera, 100 %.

## Decisions preses

- La issue era de Xavi; Manel se l'ha assignada (02/12/2026).
- Sense ADR: segueix el patró de la `TopBar` de l'APOD (TG-651).

## Errors trobats

- Un test en vermell esperava «L'has encertada!» amb el fixture `answeredQuestion`, que té el resultat incorrecte. Es va corregir en un commit `fix(test)` abans del `feat:`: [[2026-12-02-tg-665-fixture-contestat-amb-resultat-incorrecte]].
- Stryker va donar un 37,5 % a la primera passada: [[2026-12-02-tg-665-mutants-del-marge-sota-la-topbar]].
- Review de la PR #219 (Alex, 02/12/2026): els README del frontend encara parlaven del botó «Torna a l'inici»: [[2026-12-03-tg-665-readme-amb-el-boto-antic]]. Les dues primeres notes s'han afegit arran d'aquesta review: la convenció [[retroalimentacio-de-testing]] demana registrar-les.
- Review de la PR #219 (Raquel, 03/12/2026): els tests es deien `#665` i tres havien perdut la referència a TG-61: [[2026-12-03-tg-665-tests-sense-referencia-tg]].

## Canvis al vault

- [[frontend]]: secció del quiz.

## Pendent / següents passos

- [ ] Obrir la PR de `feature/TG-665-tornada-del-quiz-a-dalt` cap a `develop`.
- [ ] Avisar Xavi que la issue #665 ja és feta.
- [ ] Provar-ho a l'app (mòbil i web): no s'ha executat l'app en aquesta sessió.

## US de Taiga

- TG-665 (issue)
