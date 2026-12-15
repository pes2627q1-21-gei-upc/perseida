---
titol: "Sessió 2026-12-14: compartir una fita i exportar un esdeveniment compten per a les fites (TG-862, PR 3)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-862"]
font: "Taiga: TG-862 (criteri 2)"
etiquetes: [sessio, backend, frontend, fites]
---

# Sessió 2026-12-14 · Compartir i exportar compten per a les fites (TG-862)

## Objectiu

Tercer PR de TG-862: les fites de compartir fites i d'exportar esdeveniments s'incrementen.

## Què s'ha fet

- Taula `user_activities` (migració `e4b7c2d9f150`): què ha fet cada usuari sobre què, un cop per subjecte. Port `ActivityJournal` i adaptador `SqlActivityJournal`; `SqlActivityTotals` en compta les exportacions i les comparticions.
- `ActivityTracker.done` accepta el `subject_id`; `AchievementService.shared` compta una fita compartida només si està desbloquejada.
- Endpoints: `POST /api/users/me/achievements/{code}/shares` i `POST /api/events/{event_id}/calendar-exports`, tots dos amb sessió i 204.
- App: `shareAchievement` avisa el servidor un cop enviada (no si es tanca el menú); `exportEventCalendar` avisa després d'exportar si hi ha sessió. Si l'avís falla, la compartició o l'exportació es mantenen.
- Vegeu [[model-de-domini#Fites (implementat)]].

## Decisions

- **L'exportació continua pública:** el `.ics` no demana sessió; l'avís és una petició a part.
- **Un cop per subjecte:** tornar a compartir la mateixa fita o exportar el mateix esdeveniment no suma.
- **Compartir al web (segona revisió de manelav):** `Share.share` de react-native-web resol `undefined`; `shareAchievement` llegeix `result?.action`, així que comptar-ho i no donar error.
- **Totes les accions refresquen les fites (segona revisió):** el quiz (`useAnswerQuiz`), les subscripcions (`useToggleSubscription`), el minijoc (`useAnswerRound`) i les entrades de la cua sense connexió (`quiz.answer`, `subscription.*`, `chat.message`, `dm.message`) invaliden `achievementKeys.mine()`, com ja feia `follows/outbox.ts`.
- **El comptador es mou a l'acte (revisió de manelav):** el perfil continua muntat a les pestanyes i no tornava a demanar les fites. Ara, després d'avisar el servidor, el diàleg de la fita i `useAddToCalendar` invaliden `achievementKeys.mine()`.
