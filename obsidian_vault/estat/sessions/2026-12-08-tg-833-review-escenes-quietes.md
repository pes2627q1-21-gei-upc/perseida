---
titol: "Sessió TG-833 · review de les escenes quietes amb lector de pantalla (PR #264)"
tipus: sessio
estat: vigent
data: "2026-12-08"
us: ["TG-833"]
font: "Review de la PR #264; commits bbdd678a i d00fdf8a"
etiquetes: [sessio, accessibilitat, frontend, review]
---

# Sessió 2026-12-08 · review de les escenes quietes

## Objectiu

Atendre la review de la #264: el hook del lector de pantalla al web, el punt d'enviament del xat i la documentació.

## Què s'ha fet

- `useScreenReaderEnabled` torna `false` al web (react-native-web respon sempre `true`); al web només compta `prefers-reduced-motion`.
- `SendingDot` cancel·la el pols i deixa l'opacitat a 1 si el lector s'activa després del primer render (WCAG 2.2.2). Test de la transició `false` → `true` en vermell abans del `fix:`.
- Tercera volta de la review: `PerseidShower` no tenia cap test del lector de pantalla (`PerseidShower.calm.test.tsx`: des del principi i activat després, amb mutants morts) i l'halo `pm-pulse` del mapa (`EventMap`, nativa i web) era un bucle infinit que no s'aturava amb TalkBack: ara usa `useCalmMotion` (test en vermell abans del `fix:`).
- Nota d'error i sessió del 07/12 al dia: SHA reals, `solid` només a Android, `PerseidShower` i `MessageBubble`. Vegeu [[2026-12-07-tg-833-capcalera-i-full-transparents-i-bucle-que-talla-talkback]] i [[2026-12-07-tg-833-verificacio-fitxa-dispositius]].

## Decisions preses

- Excepció TDD del llac (el `feat:` va abans del `test:`): no es reescriu l'historial, queda documentada ([[0028-tdd-estricte-i-politica-de-testing-avancada]]).

## Canvis al vault

- [[frontend]]: transició del lector i cas web.

## Pendent / següents passos

- [x] TG-833 es tanca a Taiga amb la verificació a Android. iOS/VoiceOver no s'ha provat (només hi ha un dispositiu Android); si fa molta falta, s'obre una issue a part només per a això.

## US de Taiga

- TG-833
