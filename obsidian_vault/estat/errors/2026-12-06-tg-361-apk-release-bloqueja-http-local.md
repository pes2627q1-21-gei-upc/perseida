---
titol: "TG-361 · L'APK release E2E no podia arribar a l'API HTTP local"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Primer flux Maestro `events` amb l'APK release; captura de pantalla amb «No connection»"
fase: prova-manual
capa: frontend
regressio: "frontend/app.config.test.js::allows cleartext traffic to the local API only in an E2E build"
commit: "f1ef645a (test), 8599ca0a (fix)"
llico: cap
etiquetes: [error-testing, e2e, android]
---

# L'APK release E2E no podia arribar a l'API HTTP local

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

L'app arribava a la pantalla d'inici de sessió però el botó de prova mostrava «No connection. Check your network and try again». L'API E2E no registrava cap petició.

## Causa

Amb `targetSdk` 36 Android bloqueja el trànsit HTTP en clar a les builds release. Només el manifest de debug declara `usesCleartextTraffic="true"`, i l'APK E2E es va compilar en release perquè inclou el bundle de JavaScript. L'API E2E és HTTP (`10.0.2.2:8000`).

## Correcció

`app.config.js` afegeix `android:usesCleartextTraffic="true"` al manifest, **només** quan `EXPO_PUBLIC_E2E_BUILD=true` (mateixa condició que ja omet Firebase). Les builds normals no canvien.

## Test de regressió

`app.config.test.js`: en una build normal no hi ha `mods`; en una E2E hi ha el mod del manifest i `allowCleartext` posa l'atribut a l'element `application`. Es va veure en vermell abans de la correcció. Verificat a més amb l'APK real (manifest generat amb l'atribut).

## Lliçó

Cap canvi de skill ni de convenció. Un APK release bloqueja HTTP en clar i l'API E2E és HTTP: el workflow `e2e-mobile` ja compila `assembleRelease` amb `EXPO_PUBLIC_E2E_BUILD=true`, que ho permet només en aquesta build (vegeu [[proves-e2e]]).
