---
titol: "TG-944: el Pixel no podia descarregar el bundle d'Expo Go"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-944"]
font: "Verificació manual de TG-944 al Pixel 10 Pro amb l'entorn Docker local"
fase: prova-manual
capa: frontend
gressio: "Prova manual al Pixel 10 Pro amb Expo Go; selecció del centre i pin a LocationField"
commit:
llico: cap
etiquetes: [error-testing, frontend, android, expo-go, docker]
---

# TG-944: el Pixel no podia descarregar el bundle d'Expo Go

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Expo Go al Pixel 10 Pro mostrava «Something went wrong» i el seu registre de consola deia `Failed to download remote update` quan obria l'app des del port 8081.

## Causa

Metro estava iniciat amb `--localhost` dins del contenidor Docker, de manera que només escoltava a la interfície loopback del contenidor; el port publicat no podia arribar-hi des de l'ADB reverse del dispositiu.

## Correcció

Arrencar Metro en mode LAN dins Docker, conservar el port publicat a localhost i fer servir `adb reverse` per als ports 8081 i 8000.

## Test de regressió

Prova manual al Pixel 10 Pro: obrir l'app, entrar a «Nova sortida», confirmar el centre i comprovar pin i coordenades; capturar-ne l'evidència.

Prova real amb l’APK E2E natiu al Pixel: Metro en mode LAN i `adb reverse` han permès carregar l’app i validar el selector.

## Lliçó

Cap: ajust puntual de l'entorn de prova. Dins d'un contenidor, Metro ha d'escoltar a la interfície de xarxa, no a `localhost`.
