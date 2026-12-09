---
titol: "Sessió 2026-12-09: el minijoc a l'app (TG-97, PR 3 de 3)"
tipus: sessio
estat: vigent
data: "2026-12-09"
us: ["TG-97"]
font: "Taiga: TG-97 i tasques #767-#769; PR #242 i #279 (backend i missatges al xat)"
etiquetes: [sessio, frontend, minijoc, xat-directe]
---

# Sessió 2026-12-09 · El minijoc a l'app (TG-97)

## Objectiu

Tercer PR de TG-97: jugar el repte des de l'app, reptar des del xat directe i veure el repte i el resultat a l'històric.

## Què s'ha fet

- **Pantalla de joc (#767):** feature `minigame` (API, hooks, model i components) i ruta amagada `minigame/[challengeId]`. Regles, opció sense límit de temps, ronda amb compte enrere, puntuació, rècord i resultat. Vegeu [[frontend#Minijoc amb reptes (TG-97)]].
- **Botó «Repta» (#768):** al xat directe, al costat de bloquejar; crea el repte i obre el joc. Els errors es mostren al mateix avís que els del bloqueig.
- **Targetes al xat (#769):** els missatges del minijoc es dibuixen com una targeta que obre el repte; `MessageList` té `renderMessage` i `ChatMessage` porta `minigame` opcional.
- **Textos:** secció `minigame` als tres locales.
- **Proves:** API, model, pantalla (ronda sense límit i amb temps, reintent d'enviament, estats del repte), targeta, llista de missatges i pantalla del xat.

## Decisions

- **El text de la targeta és de l'app:** el servidor escriu el missatge en l'idioma de qui el rep i des del seu costat; qui ha reptat el veuria al revés, així que la targeta tradueix segons el tipus i qui l'ha enviat.
- **Qui soc es llegeix de `useCurrentUser`:** el repte només porta identificadors.
- **En acabar el temps s'envia el que hi ha:** el servidor ja posa 0 si arriba tard.

## Pendent

- Verificació final de la US (#770) quan entrin les PR #279 i aquesta.
