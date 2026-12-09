---
titol: "Sessió 2026-12-04/05 · TG-66 PR 3: escriptures sense connexió a sortides, publicacions, subscripcions i quiz"
tipus: sessio
estat: vigent
data: "2026-12-05"
us: ["TG-66"]
font: "Taiga TG-66, tasca #791; decisions de Raquel (04 i 05/12/2026); branca feature/TG-66-3-escriptures"
etiquetes: [sessio, offline, outbox]
---

# Sessió 2026-12-04/05 · TG-66 PR 3 (escriptures sense connexió)

## Objectiu

Tercera de les cinc PR apilades de TG-66, sobre `feature/TG-66-2b-outbox` (tasca #791). Les escriptures de sortides, publicacions, subscripcions i quiz passen per la cua quan no hi ha connexió. Detall: [[frontend#Mode offline]].

## Què s'ha fet

- **`sendOrQueue`** (`features/offline`):
  - amb connexió, crida l'API directament, com abans;
  - sense connexió, o amb un error de xarxa, encua l'operació, mostra el toast i resol `null`;
  - si encua amb connexió, fa `drain()` de seguida.
- **Identificadors:** les creacions porten `client_id` i les edicions i els esborrats, `client_updated_at`.
- **Executors:** cada feature té el seu `outbox.ts`, que es registra des del layout `(app)`.
- **Toast global nou** (`shared/ui/Toast`), amb els textos `offline.saved` i `offline.quizSaved` en ca, es i en.
- **TDD:** qa-tester ha escrit els tests en vermell i el subagent frontend els ha posat en verd. Un test va després del codi: `f9ef30e5` (editar una sortida amb connexió envia `client_updated_at`), que el `feat` `6aeb7515` ja feia.
- **Revisió (`reviewer-arquitectura`), dues rondes:**
  - **Primera:** una troballa ALTA (una operació encuada amb connexió no s'enviava) i dues MITJANES (un esborrat obsolet no tornava a la llista; el quiz quedava bloquejat amb una pregunta nova). Totes corregides amb TDD: `e840287d`, `52a15c32`, `8944c226`, `71131413`, `f89784bb` i `f6e1adbc`.
  - **Segona:** aprovable. Hi havia dues troballes BAIXES, corregides a `a0364c24`.
- **Verificació:**
  - jest, per lots i amb `--maxWorkers=2`: sortides 386, publicacions 94, esdeveniments 448, quiz 59, offline + auth 281, i toast, i18n i navegació 129;
  - typecheck i eslint: OK;
  - Stryker: 298 mutants contra 2b (només el recompte; la puntuació la dona la CI).

## Decisions

- **De Raquel:**
  - amb connexió, API directa i cua només com a recurs;
  - en crear una sortida sense connexió, es torna enrere amb l'avís;
  - la resposta del quiz queda desada a la pantalla;
  - els textos dels avisos;
  - un toast global nou (4 s, a baix);
  - **05/12/2026, fins a la PR 5:**
    - sense persona a la cache, l'escriptura falla en lloc de quedar en pausa;
    - el toast de 4 s queda com a risc acceptat de WCAG 2.2.1.
- **De l'agent:** les recull [[frontend#Mode offline]] (`networkMode: 'always'`, `currentUserKeys` en un mòdul propi, `drain` en encuar amb connexió, sense refresc quan el resultat és `null`, i el darrer toggle de subscripció).

## Errors registrats

- [[2026-12-04-tg-66-el-contracte-suposava-un-toast-compartit]]
- [[2026-12-04-tg-66-sendorqueue-acoblat-al-mock-de-usecurrentuser]]

## Pendent

- **Per a Raquel:**
  - push i publicació de la PR 3;
  - la puntuació de Stryker a la CI;
  - les aprovacions.
- **PR 4 (xat, tasca #792):** el pla és escrit i està pendent de l'aprovació de Raquel.
