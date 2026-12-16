---
titol: "TG-944: el deep link genèric d'Expo es va resoldre a una altra app"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-944"]
font: "Verificació manual de TG-944 al Pixel 10 Pro via ADB"
fase: prova-manual
capa: frontend
regressio: "Prova manual al Pixel 10 Pro: obrir Expo Go explícitament i carregar-hi el projecte local"
commit:
llico: cap
etiquetes: [error-testing, frontend, android, expo-go]
---

# TG-944: el deep link genèric d'Expo es va resoldre a una altra app

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

En tornar a obrir el projecte amb `adb shell am start -a VIEW -d exp://127.0.0.1:8081`, Android va activar una aplicació diferent d'Expo Go.

## Causa

La prova va obrir un deep link sense especificar el paquet; Android va resoldre l'intent amb el handler instal·lat per defecte.

## Correcció

Obrir Expo Go explícitament abans d'introduir l'URL de Metro, en lloc d'enviar el deep link a un handler implícit.

## Test de regressió

Prova manual al Pixel 10 Pro: el paquet en primer pla és `host.exp.exponent` i s'obre l'app Perseida servida per Metro.

## Lliçó

Cap: ajust puntual de l'invocació ADB. En automatitzar l'obertura del projecte, especificar sempre el paquet Expo Go.
