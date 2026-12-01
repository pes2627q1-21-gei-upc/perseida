---
titol: "Definition of Ready i Definition of Done"
tipus: convencio
estat: vigent
data: "2026-10-28"
us: ["TG-85", "TG-353", "TG-359", "TG-657", "TG-672"]
font: "memòria §2.1, §2.4.3; TG-359; TG-657; TG-672"
etiquetes: [convencio, dod, dor, scrum, taiga]
---

# Definition of Ready i Definition of Done

## Regla

La Definition of Done (DoD) és única i comuna a totes les US; s'hi afegeixen els criteris d'acceptació, que són propis de cada història. Una US només passa a Done si compleix tots els punts següents.

## Definition of Done

- Compleix els seus criteris d'acceptació.
- S'ha fet amb TDD estricte: l'historial de la PR mostra el commit `test:` (en vermell) abans del `feat:`/`fix:`; hi ha tests unitaris dels components modificats i, si cal, d'integració (persistència o externs) i de regressió (bugs). Cobertura: 80 % global i 90 % del codi nou; mutation testing (score ≥ 70 %) als fitxers canviats de domini (backend) i a les línies canviades dels fitxers de lògica (frontend, esmena de TG-628), automatitzats i bloquejants a la CI des de TG-359. Vegeu [[testing]] i [[0028-tdd-estricte-i-politica-de-testing-avancada]].
- Els errors trobats durant el testing i la verificació de la US són al registre `estat/errors/`, amb el test de regressió i la lliçó. Vegeu [[retroalimentacio-de-testing]].
- Totes les seves subtasques estan tancades.
- El codi s'ha integrat a `develop` mitjançant una PR que ha superat les comprovacions automàtiques (linters, comprovació de tipus, tests i Quality Gate de SonarQube Cloud, que exigeix cobertura sobre el codi nou; cap US arriba a Done sense les seves proves).
- La PR ha estat revisada i aprovada per una persona diferent de les que l'han desenvolupada.
- Si la US canvia l'arquitectura o pren una decisió rellevant, el vault d'Obsidian s'ha actualitzat (abans de fusionar la PR). Vegeu [[actualitzacio-del-vault]].

## Definition of Ready

Una US passa a Ready a Taiga quan: està redactada amb el format «Com a [rol] vull [funcionalitat] per a [benefici]», té criteris d'acceptació i ha estat descomposta en subtasques. A més, els criteris han de ser verificables (entrada, condició i resultat esperat) perquè cadascun es pugui traduir en un cas de prova.

## Estats

Subtasques:

| Estat | Significat |
|---|---|
| NEW | Existeix, encara no s'ha començat. |
| IN PROGRESS | Algú hi treballa activament. |
| READY FOR TEST | Desenvolupada; espera que una altra persona en revisi la PR. Si es fusiona passa a CLOSED; si es rebutja, torna a IN PROGRESS. |
| CLOSED | Completada i integrada. |
| NEEDS INFO | No es pot avançar fins que s'aclareixi algun aspecte. |

US (no unificats amb els de les tasques): New, Ready, In progress, Ready for test, Done i Archived. Archived vol dir que es deixa de banda de moment.

## Bloquejos a Taiga

Quan una US, una tasca o una issue depèn d'una altra, es marca com a bloquejada (`is_blocked`) i la nota de bloqueig segueix aquest format:

```text
Bloquejada per: #31, #33
```

- Els `#N` són referències de Taiga i poden ser d'una US, d'una tasca o d'una issue (comparteixen numeració dins del projecte).
- Una automatització (`.github/workflows/taiga-unblock.yml`, cada 15 minuts) desmarca l'element quan **tots** els `#N` de la nota estan tancats (estat tancat, `is_closed`). Si la nota cita un `#N` només com a context, també l'ha de tenir tancat per desbloquejar; per això a la nota només hi van referències de Taiga, mai números de PR de GitHub ni d'altres coses amb `#`.
- El prefix s'accepta sense dos punts, en majúscules o amb «només» (`Bloquejada només per la tasca #437`); no cal escriure'l així, però el format de dalt és el recomanat.
- Una nota que no comença per «Bloquejada per» (p. ex. «Esperant el client») és un bloqueig manual i l'automatització no el toca.
- Si un `#N` no existeix, l'element continua bloquejat i el log del workflow ho avisa.

Origen: [[2026-12-01-tg-672-taiga-unblock]] (TG-672): el desbloqueig exigia l'etiqueta exacta i no desbloquejava les tasques amb notes en prosa.

## Com es comprova

- Inici de la US: es comprova la DoR.
- Obertura de la PR: la plantilla de PR (`.github/pull_request_template.md`) porta la llista de comprovació que valida el revisor, incloent-hi la secció de testing i l'actualització del vault.
- Tancament de la US: es comprova la DoD.
- Sempre que sigui possible, la PR s'enllaça a la tasca o US de Taiga.

## Enllaços

- [[actualitzacio-del-vault]]: quan i com es compleix el criteri del vault.
- [[assistents-ia]]: el codi generat amb IA passa per la mateixa DoD.
- [[gitflow]]: model de branques i protecció.
- [[qualitat]] i [[testing]]: portes de qualitat i proves que formen part de la DoD.
- [[retroalimentacio-de-testing]]: registre dels errors trobats.
