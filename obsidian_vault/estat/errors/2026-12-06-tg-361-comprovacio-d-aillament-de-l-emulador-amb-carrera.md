---
titol: "TG-361 · La comprovació d'aïllament de l'emulador fallava a la CI per una carrera"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Segon intent del run de `E2E mobile` a la PR #259 (`The emulator cannot reach the E2E API at 10.0.2.2:8000`)"
fase: ci-mutants
capa: infra
regressio: "Runs de GitHub: l'intent 1 i el run amb el script corregit passen; el run de prova que falla a propòsit puja els artefactes"
commit: "1caaa065 (reintents i logcat), 528917b3 (trap abans de la configuració)"
llico: convencio
etiquetes: [error-testing, e2e, ci, android]
---

# La comprovació d'aïllament de l'emulador fallava a la CI per una carrera

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El primer run complet de `E2E mobile` va passar (els tres fluxos, 20 min). Repetit sense canviar res, va fallar abans de començar cap flux amb `The emulator cannot reach the E2E API at 10.0.2.2:8000`. Un test que passa una vegada i falla la segona **no és estable**: és exactament el que el criteri d'estabilitat de la US ha de detectar.

## Causa

El script comprovava l'aïllament (l'API respon, Internet no) just després de `adb root`, que reinicia `adbd`, i de la configuració de les regles `iptables`. En aquell moment la xarxa de l'emulador encara podia no estar llesta, i la comprovació era d'un sol intent. No era un defecte de l'app ni de les regles: la comprovació era la fràgil.

Un segon defecte, descobert en provar els artefactes: la funció de neteja (que recull el `logcat`) es registrava **després** d'aquests passos, de manera que una fallada de la configuració no deixava res per pujar. El primer intent de provar-ho va caure en la mateixa carrera abans d'arribar a la fallada forçada i tampoc va demostrar res.

## Correcció

A `infra/scripts/e2e-mobile-run.sh`: la comprovació de l'API reintenta fins a 20 vegades cada 3 s (la de «Internet bloquejat» continua sent d'un sol intent: un rebuig immediat és el resultat correcte); el `trap` de neteja es registra al principi i guarda `logcat.txt` entre els artefactes. `shellcheck` net.

## Test de regressió

No hi ha un test unitari d'un workflow. L'evidència són runs reals a GitHub: el run amb el script corregit passa, i una branca de prova descartable (eliminada després) que fa fallar el script a propòsit després d'instal·lar l'APK va pujar l'artefacte `e2e-mobile-failure` (127 KB, amb el `logcat` i un fitxer de prova).

## Lliçó

Una comprovació d'entorn que s'executa just després d'un reinici (aquí `adb root`) ha de reintentar, i el que recull els artefactes s'ha de registrar abans de qualsevol pas que pugui fallar. Per a un workflow nou, un sol run verd no prova estabilitat: cal repetir-lo.

Aplicada a [[testing#Entorn de les proves E2E (TG-361)]].
