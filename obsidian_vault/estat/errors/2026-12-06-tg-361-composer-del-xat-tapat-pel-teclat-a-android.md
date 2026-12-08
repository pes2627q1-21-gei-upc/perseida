---
titol: "TG-361 · El composer del xat queda tapat pel teclat a Android"
tipus: error-testing
estat: corregit
data: "2026-12-06"
us: ["TG-361"]
font: "Flux Maestro `chat` a l'emulador Android 34 (320x640) i en un Pixel 10 Pro amb Android 17"
fase: prova-manual
capa: frontend
regressio: "frontend/src/shared/ui/useKeyboardInset.test.tsx; ChatRoomScreen.test.tsx i DirectConversationScreen.test.tsx (padding per l'inset del teclat)"
commit: "1b3c7d6c (test), ad9196ae (fix chat), 1af632a6 (test), f9d60d70 (fix xat directe)"
llico: convencio
etiquetes: [error-testing, e2e, android, xat]
---

# El composer del xat queda tapat pel teclat a Android

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

El flux `chat` tocava `chat-message-input`, escrivia «TG361 online» i esperava `chat-send` habilitat, que no apareixia. La captura mostrava el teclat obert i ni el camp ni el botó d'enviar es veien; la jerarquia d'Android no els contenia. Passava a l'emulador (API 34, 320x640) i en un Pixel 10 Pro (Android 17). **No era un problema de les proves: un usuari real tampoc veia què escrivia.**

## Causa

Es va mesurar en lloc de suposar, amb una build amb `console.log` temporal (no commitada) i `logcat`. Valors en dp al Pixel 10 Pro:

- finestra 918; teclat amb `screenY` 557,7 i alçada 336,4: tapa 360 dp;
- la jerarquia mostrava `chat-room-keyboard` fins al límit inferior de la pantalla: el layout **no es redimensiona** amb el teclat.

Dues causes juntes:

1. L'app és *edge to edge* (`edgeToEdgeEnabled=true`, `targetSdk` 36): `adjustResize` ja no encongeix el layout i el teclat es dibuixa damunt del contingut. A Android la pantalla no aplicava cap padding (`KeyboardAvoidingView` sense `behavior`).
2. `KeyboardAvoidingView` llegeix la seva `y` **relativa al pare** (0), no a la finestra (200 dp sota la barra). Amb `padding` o `height` calcula `718 − 557,7 = 160` dp en lloc de 360. Per això els tres intents anteriors (configuració existent, `behavior="height"` i `react-native-keyboard-controller`) no ho van arreglar.

## Correcció

Hook `useKeyboardInset` (`src/shared/ui`): a Android, `alçada de la finestra − screenY` del teclat en `keyboardDidShow`, i 0 en `keyboardDidHide`. `ChatRoomScreen` i `DirectConversationScreen` (que tenia el mateix defecte) l'apliquen com a `paddingBottom` del contenidor del teclat. iOS manté `KeyboardAvoidingView` amb `padding`. No cal cap dependència nova; la còpia `backup/TG-361-keyboard-controller` queda descartada.

## Test de regressió

`useKeyboardInset.test.tsx` (7 tests: Android baix/amunt/canvi d'alçada/amagat/fora de la finestra/neteja d'oients, i iOS a 0) i un test a cada pantalla que comprova el `paddingBottom` de 0 a 360 i de tornada. Es van veure en vermell abans del codi (commits `test:` abans dels `fix:`). Verificat a més al Pixel 10 Pro: el flux `chat` abreujat (sense mode avió) escriu, envia i veu «TG361 online».

## Lliçó

Quan un problema de disposició no cedeix després d'un parell d'intents, **mesurar** (coordenades reals per `logcat`) abans d'un tercer intent: amb una sola build de diagnòstic es va veure el desfasament de 200 dp que tres «arreglos» a cegues no havien vist. Aplicada a [[testing#Entorn de les proves E2E (TG-361)]].
