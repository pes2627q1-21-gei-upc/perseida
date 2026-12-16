---
titol: "TG-81: el veredicte recordat es podava abans que arribés la lectura antiga"
tipus: error-testing
estat: corregit
data: "2026-12-10"
us: ["TG-81"]
font: "review de raquelrubiosuarez a la PR #274 (10/12/2026)"
fase: review
capa: frontend
regressio: "frontend/src/features/chat/hooks/useLiveConversation.test.tsx::an old copy written into the cache does not take it back"
commit: "ddf60d8f"
llico: cap
etiquetes: [error-testing, moderacio]
---

# El veredicte recordat es podava abans que arribés la lectura antiga

## Símptoma

Un missatge propi podia tornar enrere quan una resposta de l'historial llegida abans del veredicte arribava després: d'`approved` a «En revisió» i, al xat directe, també d'`approved` a «S'està avaluant».

## Causa

`withVerdicts` només aplicava el veredicte a un missatge `pending`. A més, `useLiveConversation` oblidava el veredicte quan la memòria cau ja el tenia, cosa que passa just després de la trama. El test de la correcció anterior només cobria una consulta en vol, que atura la poda; la lectura per marcar com a llegit (`useDirectConversation`) escriu a la memòria cau sense passar per la consulta.

## Correcció

`withVerdicts` compara l'ordre `pending` < `in_review` < `approved` i els veredictes es conserven mentre la conversa és oberta.

## Test de regressió

`frontend/src/features/chat/hooks/useLiveConversation.test.tsx`: «an old copy written into the cache does not take it back» (tres casos) i el cas «the approval, after in_review,».

## Lliçó

Cap canvi a les skills: en provar una carrera, el test ha de cobrir tots els camins que escriuen la mateixa memòria cau, no només la consulta.
