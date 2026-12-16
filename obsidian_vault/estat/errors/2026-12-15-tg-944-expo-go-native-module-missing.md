---
titol: "TG-944: Expo Go no inclou el mòdul natiu de notificacions"
tipus: error-testing
estat: corregit
data: "2026-12-15"
us: ["TG-944"]
font: "Validació manual de TG-944 al Pixel 10 Pro"
fase: prova-manual
capa: frontend
regressio: "Prova manual al Pixel 10 Pro amb un build natiu de l'app"
commit:
llico: cap
etiquetes: [error-testing, frontend, android, expo-go]
---

# TG-944: Expo Go no inclou el mòdul natiu de notificacions

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

Expo Go tancava Perseida en carregar l'arrel perquè no trobava `ExpoTopicSubscriptionModule`, utilitzat per `expo-notifications`.

## Causa

La versió instal·lada d'Expo Go no porta el mòdul natiu requerit per aquesta app.

## Correcció

Compilar un APK E2E amb els mòduls de l'app dins d'un contenidor Docker i instal·lar-lo al Pixel.

## Test de regressió

Validació manual al Pixel 10 Pro: obrir «Nova sortida», fixar les coordenades, veure el pin i consultar els locals recomanats contra el backend E2E.

## Lliçó

Cap: per provar una app que requereix mòduls natius absents d'Expo Go, utilitzar un development build o un APK natiu.
