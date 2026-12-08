---
titol: "Verificació de la fitxa tècnica TG-55 en dispositius reals (TG-833)"
tipus: sessio
estat: vigent
data: "2026-12-07"
us: ["TG-833", "TG-55"]
font: "Pixel 10 Pro per USB, Metro i backend locals, TalkBack"
etiquetes: [sessio, accessibilitat, android, tg-833]
---

# Sessió 2026-12-07 · verificació de la fitxa tècnica en dispositius reals

## Entorn

- **Dispositiu:** Google Pixel 10 Pro, Android 17, 1080×2410, 420 dpi. Build de debug (app 0.3.0) amb Metro i backend locals, amb el login de prova E2E ([[proves-e2e]]).
- **iOS:** sense dispositiu. **VoiceOver no s'ha provat**: només hi ha un dispositiu Android. TG-833 es tanca amb la verificació a Android; si fa molta falta, s'obre una issue a part només per a iOS/VoiceOver (l'emulació al navegador no el substitueix).

## Resultats a Android

- **Text al 200 %** (`font_scale`): la fitxa es llegeix i fa scroll. Fora de la fitxa: la pestanya «Agenda» es trunca, el títol «Esdeveniments» parteix la paraula i el botó d'estrella es retalla.
- **Reduir moviment** (escales d'animació a 0): la fitxa es veu bé.
- **Reduir transparència:** Android no té aquesta opció. Es va corregir la transparència de la capçalera i del full (vegeu [[2026-12-07-tg-833-capcalera-i-full-transparents-i-bucle-que-talla-talkback]]).
- **TalkBack** (provat per la persona): es llegeixen etiqueta, data, il·luminació i distància. Corregit: el llac en bucle feia perdre el focus.

## Defectes oberts (seguiment)

- TalkBack se salta el títol «Fitxa tècnica» en navegar amb lliscaments.
- En tocar una targeta d'instrument, el focus salta a «Dades tècniques».
- «Il·luminació» es llegeix «I L luminació» perquè la veu de TTS és en castellà; Android amb React Native no deixa fixar l'idioma per element.

## Canvis

`GlassPanel` amb `solid` a `TopBar` i `EventSheet`; hook `useScreenReaderEnabled` i `Lake` aturat amb lector de pantalla. `useCalmMotion` (reduce motion o lector) a `Lake`, `PerseidShower` i el punt d'enviament de `MessageBubble`; al web el lector no es llegeix (react-native-web sempre diu que sí). TDD amb commit `test:` abans del `fix:`, **tret del llac**: el `feat:` be02b4e7 va abans del seu test 270268d8; no s'ha reescrit l'historial i queda com a excepció explícita (ADR-0028).

## Verificació

`pnpm lint` i `pnpm typecheck` nets; 329 suites i 4410 tests passats; cobertura 98,7 % global.
