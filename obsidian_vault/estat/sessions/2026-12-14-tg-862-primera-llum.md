---
titol: "Sessió 2026-12-14: «Primera llum» i la ratxa no pujaven en obrir l'APOD (TG-862, PR 1)"
tipus: sessio
estat: vigent
data: "2026-12-14"
us: ["TG-862"]
font: "Taiga: TG-862 (criteri 1)"
etiquetes: [sessio, frontend, fites, ratxa, apod]
---

# Sessió 2026-12-14 · La imatge del dia compta per a la ratxa (TG-862)

## Objectiu

Primer PR de TG-862: en obrir la imatge del dia, «Primera llum» passa de 0/1 a 1/1.

## Causa

`GET /api/apod` registra l'activitat del dia (ratxa i fites de ratxa) només si la petició porta sessió (`OptionalSessionDep`). L'app la demanava sense capçalera d'autorització, així que el servidor no sabia qui la llegia i no comptava mai el dia.

## Què s'ha fet

- `getApodToday` envia la sessió amb `withSession` quan n'hi ha al dispositiu (amb la renovació en un 401); sense sessió continua demanant l'APOD com a pàgina pública.
- Proves: amb sessió la petició porta `Bearer`, sense sessió no en porta i la resposta és la mateixa. Vegeu [[frontend#Fites: targetes de progrés al perfil (TG-57)]].

## Pendent

- PR 2: les altres fites (quiz, esdeveniments, missatges) no reben cap activitat i el progrés només és real per a la ratxa i els seguidors.
- PR 3: compartir una fita i exportar un esdeveniment.
- «També si s'obre des del feed»: el feed (TG-860) encara no existeix; quan hi sigui, ha de fer servir `getApodToday` o la mateixa petició amb sessió.
