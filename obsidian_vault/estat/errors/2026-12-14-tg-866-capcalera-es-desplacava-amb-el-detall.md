---
titol: "TG-866: el títol i el tancament es desplaçaven amb el detall"
tipus: error-testing
estat: corregit
data: "2026-12-14"
us: ["TG-866"]
font: "Review de la PR #312 a GitHub (2026-12-14)"
fase: review
capa: frontend
regressio: "frontend/src/features/events/components/EventSheet.subscription.test.tsx::TG-866 keeps the header fixed while the warning and details scroll on a short wide panel"
commit: "44c38809, 2a56bfd9"
llico: skill
etiquetes: [error-testing, frontend, esdeveniments, responsive, accessibilitat]
---

# TG-866: el títol i el tancament es desplaçaven amb el detall

## Símptoma

En un panell lateral curt, el títol, l'estrella i el botó de tancar quedaven dins del mateix `ScrollView` que els avisos i el detall. En desplaçar el contingut també desapareixien les accions principals.

## Causa

La capçalera del detall es renderitzava com el primer element del cos desplaçable. La prova anterior amb `fontScale: 2` només comprovava que tots els elements eren dins del `ScrollView`.

## Correcció

Al panell lateral, la capçalera queda fixa i el `ScrollView` conté els avisos i els detalls. El full inferior conserva el seu comportament existent.

## Test de regressió

`EventSheet.subscription.test.tsx` configura una alçada de 280 i `fontScale: 2`; comprova que capçalera i tancament són fora del `ScrollView`, mentre l'avís i els detalls continuen a dins.

## Lliçó

En panells laterals estrets, fixa el títol i les accions principals i desplaça el cos; valida-ho amb text gran i un viewport curt. Vegeu `.agents/skills/frontend-component/SKILL.md`.
