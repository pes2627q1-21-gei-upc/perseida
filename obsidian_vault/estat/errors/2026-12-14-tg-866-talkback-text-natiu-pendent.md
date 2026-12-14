---
titol: "TG-866: TalkBack i l'escala nativa del text resten pendents de prova"
tipus: error-testing
estat: obert
data: "2026-12-14"
us: ["TG-866"]
font: "Punt 4 de la review de la PR #312 a GitHub (2026-12-14)"
fase: review
capa: frontend
regressio: "Pendent: prova manual del panell amb TalkBack i l'escala de text del sistema operatiu"
commit: "—"
llico: skill
etiquetes: [error-testing, frontend, esdeveniments, android, accessibilitat]
---

# TG-866: TalkBack i l'escala nativa del text resten pendents de prova

## Símptoma

La review no trobava evidència de TalkBack ni de l'escala de text del sistema operatiu. El test automatitzat fixa `fontScale: 2`, però això no verifica les opcions d'accessibilitat del dispositiu ni la lectura i el focus de TalkBack.

## Causa

La suite Docker executa Jest i no té cap dispositiu Android connectat (`adb devices` no n'enumera cap); per tant, no s'ha pogut recollir evidència manual de plataforma.

## Correcció

La prova automatitzada amb text ampliat queda registrada. La validació manual de plataforma continua pendent i no es considera verificada.

## Test de regressió

`EventSheet.subscription.test.tsx` cobreix el cas de component amb alçada curta i `fontScale: 2`. Cal una prova manual del panell lateral amb TalkBack i l'escala de text nativa per tancar aquest punt.

## Lliçó

Una prova de component amb `fontScale` no substitueix la verificació de TalkBack ni la configuració de text del sistema. Si el criteri demana una prova de plataforma, registra el dispositiu i el resultat; deixa el criteri pendent si no hi ha dispositiu. Vegeu `.agents/skills/frontend-component/SKILL.md`.
