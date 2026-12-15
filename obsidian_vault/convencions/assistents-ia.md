---
titol: "Ús d'assistents de codi d'IA"
tipus: convencio
estat: vigent
data: "2026-10-28"
us: ["TG-85", "TG-342", "TG-353"]
font: "memòria §2.10, §2.4.4, §2.5; PR #52 (TG-342); ADR-0028 (TG-353)"
etiquetes: [convencio, ia, agents, skills, claude-code]
---

# Ús d'assistents de codi d'IA

## Regla

Els assistents són un suport: la persona que obre la PR és responsable de tot el codi que hi conté, l'hagi escrit ella o un assistent.

## Eines

- Claude Code: assistent agèntic que treballa sobre el monorepo; eina principal de desenvolupament.
- Assistents conversacionals (Claude, Gemini): consultes puntuals, conceptes i esborranys de disseny o documentació.
- Cada membre pot triar l'assistent, però tots segueixen el mateix procés i regles.

## Context compartit

Els assistents parteixen del vault d'Obsidian (arquitectura, decisions, convencions i sessions; l'estat de les US és a Taiga), que s'actualitza al final de cada sessió i en cada decisió nova (vegeu [[actualitzacio-del-vault]]).

- `AGENTS.md` és el fitxer canònic d'instruccions; `CLAUDE.md` l'importa i `GEMINI.md` hi apunta.
- Skill `vault-context`: protocol de lectura i escriptura del vault.
- Hooks `SessionStart` de Claude Code (`.claude/settings.json`): injecten l'índex del vault i executen `skills-de-tercers.mjs --hook`, que detecta les skills de disseny de tercers (opcionals) i suggereix instal·lar-les; `PERSEIDA_SKILLS_HINT=off` el silencia ([[0027-skills-de-disseny-de-tercers-subordinades-a-frutiger-cosmo]]).
- Skills d'Obsidian obligatòries: `obsidian-markdown` per a tot fitxer del vault, `obsidian-bases` per a `.base` i `json-canvas` per a `.canvas`. Per llegir pàgines web s'usa `defuddle`.
- Subagents especialitzats (`backend`, `frontend`, `devops`, `reviewer-arquitectura`, `qa-tester`): font única a `.agents/agents/`; `node .agents/scripts/sync-agents.mjs` genera els fitxers de cada eina ([[0021-subagents-agnostics-i-generador]]). Si tenen dubtes, s'aturen i retornen un bloc `PREGUNTES PER A L'HUMÀ`: no inventen res.
- Límit del «només lectura» a Codex: el fitxer generat de `reviewer-arquitectura` (`.codex/agents/*.toml`) no pot fixar `sandbox_mode`, que s'hereta de la sessió pare; per tant, el read-only només és una instrucció al prompt, no una barrera del sandbox. Si cal garantir-lo, s'ha d'arrencar la sessió de Codex en mode només lectura ([[0021-subagents-agnostics-i-generador]]).
- Skills de procés i disseny: `estetica-frutiger-cosmo` (tot el que sigui visual; orquestra `frontend-design` i `ui-ux-pro-max`) i `implementar-us` (porta una US de Taiga de cap a cap: llegeix per l'MCP de Taiga, pregunta, planifica en simple, espera aprovació, implementa i verifica criteris i DoD). Mai es posen credencials de Taiga al repo.
- Onboarding i pràctiques d'enginyeria: skill agnòstica `onboarding-enginyeria` i subagent homònim, documentats a [[onboarding-enginyeria]]. La skill viu a `.agents/skills/` i l'agent a `.agents/agents/`; els formats natius de l'agent es generen amb `node .agents/scripts/sync-agents.mjs`.
- Skills de testing (TDD estricte, [[0028-tdd-estricte-i-politica-de-testing-avancada]]): `testing-tdd` (cicle red-green-refactor per capa, commit `test:` abans del `feat:`), `testing-integracio` (serveis reals, `respx`, stubs per port, migracions, contracte), `testing-mutation` (mutmut/Stryker, score ≥ 70 % al domini) i `testing-property-based` (hypothesis/fast-check). Des de TG-360 (contracte, arquitectura, migracions) i TG-359 (llindars de cobertura i mutation testing) les eines respectives estan instal·lades i bloquegen la CI; la resta d'eines continuen previstes (US #361-#362). El subagent `qa-tester` escriu el test en vermell **abans** del codi i el lliura a `backend`/`frontend`; `reviewer-arquitectura` comprova l'ordre `test:` abans de `feat:`, els unitaris del codi modificat, la cobertura i el mutation.
- Skills de review: `revisar-pr` (review d'una PR d'una altra persona: llegeix per `gh`, MCP de GitHub o en local; comprova CI, lint, tipus i tests; delega a `reviewer-arquitectura`; no publica res sense confirmació) i `rebre-review` (verifica cada comentari rebut contra el codi abans d'aplicar-lo o respondre'l, i comprova CI, lint, tipus i tests). Les dues poden llegir la US/tasca de Taiga com a context opcional.
- `.agents/skills/` és la font única de les skills; `.claude/skills/` és una còpia generada amb `node .agents/scripts/sync-skills.mjs` i no s'edita a mà. El workflow `skills-sync-check` verifica la sincronització.

## Procés

1. Inici: l'assistent llegeix el context compartit i la US i els criteris d'acceptació a Taiga.
2. Desenvolupament: sempre en una branca `feature/*` (`release/*` i `hotfix/*` no es creen ni s'hi treballa llevat que la persona ho demani explícitament: criteri d'aquest repo, la memòria no els preveu per als agents); la persona revisa cada canvi abans del commit i executa tests i linters en local. TDD estricte ([[0028-tdd-estricte-i-politica-de-testing-avancada]]): l'assistent escriu el test en vermell abans del codi (commit `test:` abans de `feat:`) i la persona revisa que es derivi dels criteris d'acceptació i que l'assistent no hagi tocat el test per fer-lo passar.
3. PR: mateixes portes que la resta (CI, Quality Gate, revisió d'una altra persona); la plantilla de PR té una casella per indicar si s'ha usat un assistent i en quines parts.
4. Tancament: si s'ha pres una decisió nova, s'actualitza el vault.
5. Retrospectiva: es valora en quines tasques han ajudat, quins errors s'han detectat i com millorar el context.

Usos: planificació i disseny (esborranys revisats per l'equip), codi repetitiu, depuració i refactorització, tasques automatitzades dins d'una `feature/*` i documentació.

## Límits

- Cap codi s'integra si l'autor no l'entén i no el pot explicar al revisor.
- Mai es comparteixen amb els assistents secrets ni credencials (`.env`, tokens) ni dades personals d'usuaris.
- Es comprova que llibreries, funcions i paràmetres proposats existeixen; les dependències noves s'afegeixen amb `uv` o `pnpm` i versió fixada.
- Els assistents no fan push, merge ni PR si la persona no ho demana, i no poden fusionar codi ni saltar-se regles: `develop` i `main` estan protegides (vegeu [[gitflow]]).

## Enllaços

- [[definition-of-done]]
- [[gitflow]]
- [[testing]]
- [[0028-tdd-estricte-i-politica-de-testing-avancada]]
- [[actualitzacio-del-vault]]
- [[notes-obsidian]]
- [[llegir-el-vault-com-a-agent]]
- [[onboarding-enginyeria]]
- [[0014-context-compartit-per-a-assistents-d-ia]]
- [[0015-skills-agnostiques-i-vault-en-catala]]
