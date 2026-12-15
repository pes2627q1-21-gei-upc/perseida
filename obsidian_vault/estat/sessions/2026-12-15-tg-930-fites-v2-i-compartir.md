---
titol: "Sessió 2026-12-15 · TG-930 fita següent i compartir insígnia"
tipus: sessio
estat: vigent
data: "2026-12-15"
us: ["TG-930"]
font: "Issue #930 de Taiga, detectada a la revisió de la US #861"
etiquetes: [sessio, frontend, fites]
---

# Sessió 2026-12-15 · TG-930 fita següent i compartir insígnia

## Objectiu

Que la targeta de progrés de Fites mostri el pas següent (p. ex. 1/5) i no una fita ja assolida (1/1), i que el botó de compartir insígnia funcioni a la web.

## Què s'ha fet

- `categoryProgress`: la fita que es mostra és la primera bloquejada que encara no ha assolit la meta; si totes l'han assolida, la primera d'elles.
- `shareAchievement`: si el navegador no té `navigator.share`, copia el text al porta-retalls i retorna `'copied'`. Una còpia no es registra com a compartició. El diàleg ho avisa amb un missatge d'estat (ca, es, en).
- `AchievementService.list_progress` (review de la PR #334): concedeix, de forma idempotent, les fites bloquejades amb el valor actual ja a la meta; sense això la insígnia es quedava bloquejada i no es podia compartir.
- Tests en vermell en un commit `test:` abans del `fix:`, al frontend i al backend.

## Decisions preses

Cap ADR. La causa de l'1/1 és que `current` surt dels totals històrics i `unlocked` de `user_achievements`, que només s'escriu en una acció nova; la persona va triar arreglar-ho a la PR (servidor + targeta). La «v2» de la issue és la fita següent de la categoria. Comportament natiu de compartir al mòbil: no provat ni tocat.

## Canvis al vault

- [[frontend]] i [[model-de-domini]]
- [[2026-12-15-tg-930-fita-assolida-sense-concedir]]
- [[2026-12-15-tg-930-compartir-fita-sense-menu-al-web]]

## Pendent / següents passos

- [ ] Comprovar a l'app que ja no es veu l'1/1 i que la insígnia es pot compartir; provar compartir en un mòbil.
- [ ] PR cap a `develop`, review d'una altra persona i fusió.

## US de Taiga

- TG-930
