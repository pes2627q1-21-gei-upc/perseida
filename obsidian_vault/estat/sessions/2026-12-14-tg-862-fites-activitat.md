---
titol: "Sessió 2026-12-14: les fites reben el quiz, les subscripcions i els missatges (TG-862, PR 2)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-862"]
font: "Taiga: TG-862 (criteri 2)"
etiquetes: [sessio, backend, fites]
---

# Sessió 2026-12-14 · Les fites reben l'activitat (TG-862)

## Objectiu

Segon PR de TG-862: les fites de quiz, esdeveniments, social i minijoc s'incrementen en fer la seva acció.

## Causa

Només la ratxa, els seguidors i el minijoc avisaven les fites. El quiz, les subscripcions i els missatges no ho feien, i el progrés només era real per a la ratxa i els seguidors (la resta sortia a 0 fins desbloquejar-se).

## Què s'ha fet

- Port `ActivityTracker` (`domain/shared`): la feature diu què ha passat i les fites en llegeixen el total. Així el quiz, els esdeveniments i els xats no han de comptar res ni importar les fites.
- Port `ActivityTotals` i adaptador `SqlActivityTotals`: una consulta per al quiz, les subscripcions i els missatges, i les estadístiques del minijoc.
- `QuizService`, `SubscriptionService`, `ChatService` i `DirectChatService` avisen després de desar (una resposta, una subscripció nova, un missatge nou; un reintent no compta). Si les fites fallen, l'acció es manté.
- El progrés de les fites surt dels totals. Vegeu [[model-de-domini#Fites (implementat)]].

## Decisions

- **Sense escriure en llegir:** les fites es desbloquegen quan es fa l'acció, no en consultar-les.
- **Missatges:** compten els de text que escriu l'usuari; els del minijoc els publica el servidor.

## Pendent

- PR 3: compartir una fita i exportar un esdeveniment.
