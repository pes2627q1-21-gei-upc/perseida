---
titol: "TG-672: el desbloqueig de Taiga només entenia el format exacte de la nota"
tipus: error-testing
estat: corregit
data: "2026-12-01"
us: ["TG-672"]
font: "Issue TG-672; historial de la tasca #454 a Taiga; logs del workflow taiga-unblock (execucions amb «Total desbloquejades: 0»)"
fase: prova-manual
capa: infra
regressio: ".github/scripts/test_taiga_unblock.py::ParseBlockersTest::test_accepts_prose_notes_and_collects_every_ref"
commit: "453a046f"
llico: convencio
etiquetes: [error-testing]
---

# TG-672: el desbloqueig de Taiga només entenia el format exacte de la nota

> [!info] Fases
> `roig-inesperat` · `prova-manual` · `ci-mutants` · `review`. Estat: `obert` o `corregit`. Lliçó: `skill`, `convencio` o `cap`. Vegeu [[retroalimentacio-de-testing]].

## Símptoma

La tasca #454 (nota `Bloquejada per #77`) va seguir bloquejada després que la US #77 passés a Done (26/11); algú la va haver de desbloquejar a mà l'1/12. Nou tasques més (#400 a #412, nota `Bloquejada només per la tasca #437 de #64 (…)`) tenien tots els bloquejadors tancats i continuaven bloquejades. El workflow acabava en verd cada 15 minuts amb «Total desbloquejades: 0».

## Causa

`parse_blockers` exigia que la nota comencés exactament per `Bloquejada per:` (amb dos punts). Qualsevol variant en prosa (sense dos punts, amb «només», en majúscules) es llegia com un bloqueig manual i s'ignorava sense cap avís. Els tests només cobrien el format exacte, i la convenció no era escrita enlloc fora de la docstring del script, així que les notes escrites a mà i per agents no la seguien. No era un problema de les tasques: el script ja les llegia.

## Correcció

El prefix s'accepta sense distingir majúscules, amb o sense dos punts i amb «només»; es recullen tots els `#N` de la nota i han d'estar tots tancats. El script també carrega les issues (poden bloquejar i ser bloquejades). La convenció queda documentada a [[definition-of-done]] i als README d'infra.

## Test de regressió

`.github/scripts/test_taiga_unblock.py`: `test_accepts_prose_notes_and_collects_every_ref`, `test_accepts_notes_without_colon`, `test_prefix_is_case_insensitive`, `test_repeated_refs_are_collected_once` i `test_prose_note_with_context_ref_waits_for_every_cited_ref`.

## Lliçó

Un format que una automatització llegeix s'ha de documentar allà on l'escriuen les persones i els agents ([[definition-of-done]], «Bloquejos a Taiga»), i el parser no ha de descartar en silenci el que no reconeix. Els tests d'un parser han de partir de dades reals, no només del format ideal.
