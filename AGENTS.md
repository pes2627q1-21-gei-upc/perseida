# AGENTS.md

Instruccions per als agents d'IA que treballen en aquest repositori (estàndard AGENTS.md; Claude Code el llegeix via `CLAUDE.md`).

## Projecte

Perseida és una app mòbil multiplataforma de divulgació i seguiment d'esdeveniments astronòmics (projecte PES, UPC-FIB).
Monorepo amb app i panell d'administració, backend, infraestructura i documentació del projecte.
Més context: [README.md](README.md) i [obsidian_vault/00-index.md](obsidian_vault/00-index.md).

## Regles obligatòries

1. Abans de qualsevol canvi, llegeix el vault amb la skill `vault-context` (`.agents/skills/vault-context/SKILL.md`).
2. Tot fitxer de `obsidian_vault/` es crea/edita **amb** la skill `obsidian-markdown`; `.base` amb `obsidian-bases`; `.canvas` amb `json-canvas`. Per llegir pàgines web, `defuddle`.
3. Si la US canvia l'arquitectura o pren una decisió rellevant, actualitza el vault **abans de fusionar la PR** (DoD).
4. Al final de cada sessió: entrada a `obsidian_vault/estat/sessions/`.
5. Segueix GitFlow i la política de PR; no facis push, merge ni PR sense que ho demani la persona, que és responsable de tot el codi.
   - Branques: `main` (producció; un push hi dispara el CD), `develop` (integració, CI), `feature/*` (des de `develop`; en una pila de PR apilades amb `gh stack`, des de la `feature/*` anterior de la pila, cada PR apunta a l'anterior i la primera a `develop`; com a màxim una US), `release/*` (la talla el Scrum Master de l'sprint des de `develop` abans de la review; només bugfixes, documentació i canvis de versió) i `hotfix/*` (des de `main`, errors urgents en producció).
   - Cap push directe a `main` ni a `develop`. PR cap a `develop`: CI verda i aprovació d'una persona que no sigui l'autora; cap a `main`: CI obligatòria, aprovació opcional.
   - Treballa sempre en `feature/*` (memòria §2.10.4). `release/*` i `hotfix/*` no els creïs ni hi treballis llevat que la persona ho demani explícitament (criteri d'aquest repo; la memòria no els preveu per als agents). No pots fusionar ni saltar-te les proteccions de les branques.
   - Qui obre la PR és responsable de tot el codi que hi porta i ha de poder explicar-lo (vegeu [assistents-ia](obsidian_vault/convencions/assistents-ia.md)).
6. Cap secret, `.env`, token o dada personal als fitxers ni al vault.
7. Verifica que les llibreries/APIs existeixen; dependències amb `uv`/`pnpm` i versió fixada.

Detall dels punts 1, 3 i 4:
- Protocol de lectura/escriptura: skill `vault-context` i [guia](obsidian_vault/guies/llegir-el-vault-com-a-agent.md).
- Definition of Done: [definition-of-done](obsidian_vault/convencions/definition-of-done.md).
- Quan i com actualitzar el vault: [actualització del vault](obsidian_vault/convencions/actualitzacio-del-vault.md).
- Sessions: `obsidian_vault/estat/sessions/`. L'estat de les US i de l'sprint és a Taiga.

## Skills

```bash
node .agents/scripts/sync-skills.mjs
```

Les skills es mantenen a `.agents/skills/` (font de veritat, per a tots els agents). Claude Code llegeix `.claude/skills/`, una còpia generada i versionada: no l'editis a mà. Després de canviar `.agents/skills/`, executa `node .agents/scripts/sync-skills.mjs` i fes commit de tots dos directoris; el workflow `skills-sync-check` falla si divergeixen.

## Subagents i skills de desenvolupament

Per delegar feina especialitzada hi ha sis subagents (`backend`, `frontend`, `devops`, `reviewer-arquitectura`, `qa-tester`, `onboarding-enginyeria`) i skills per crear entitats, services, ports i adaptadors del backend (`backend-*`), components, pàgines, formularis, crides a l'API i jocs del frontend (`frontend-*`) i la gestió d'errors (`gestio-errors`) i el testing (`testing-tdd`, `testing-integracio`, `testing-mutation`, `testing-property-based`; **TDD estricte**: el test en vermell va en un commit `test:` abans del `feat:`, ADR-0028). **Tot el que sigui visual passa per `estetica-frutiger-cosmo`**, que orquestra `ui-ux-pro-max` i `frontend-design`. Per portar una US de Taiga de cap a cap (llegir-la, planificar-la, implementar-la i verificar criteris i DoD), `implementar-us`.

- **No inventis res:** davant qualsevol dubte o dada que falti, atura't abans d'escriure codi i pregunta a la persona. Un subagent que no pot preguntar retorna a l'agent principal un bloc `PREGUNTES PER A L'HUMÀ`.
- **Skills de disseny de tercers (opcionals, a nivell d'usuari):** Emil Kowalski, Impeccable i Taste reforcen el frontend però **no són al repo ni tothom les té**. El hook d'inici (`node .agents/scripts/skills-de-tercers.mjs`) diu quines hi són: si hi són, usa-les segons `.agents/skills/estetica-frutiger-cosmo/references/skills-de-tercers.md`; si no, continua amb les del repo i suggereix a la persona, una sola vegada, instal·lar-les. **El brief de «Frutiger Cosmo» (ADR-0020) guanya sempre**: no deixis que cap d'elles canviï paleta, tipografia ni materials, i amb Impeccable no executis `init`, `document`, `extract`, `live`, `generate` ni `hooks` (crearien `PRODUCT.md`/`DESIGN.md` que competirien amb el vault). Decisió: ADR-0027.
- Font única dels subagents: `.agents/agents/`. Els fitxers natius són generats i no s'editen a mà: `.claude/agents`, `.codex/agents`, `.opencode/agents`, `.github/agents` i `.gemini/agents` (Antigravity llegeix `.agents/agents/`; Cursor, `.claude/agents/`). Després de canviar `.agents/agents/`: `node .agents/scripts/sync-agents.mjs` i commit de tot. DeepSeek no té format propi: s'usa dins d'aquestes eines.
- Arquitectura i convencions: ADR 0016–0021 al vault (acceptades). Estètica del frontend: «Frutiger Cosmo · Cel viu» (skill `estetica-frutiger-cosmo`); l'app és mobile-first i l'admin pensat per a portàtil, tot responsive. Accessibilitat WCAG 2.2 AA obligatòria a tot el frontend (guia a `.agents/skills/frontend-component/references/accessibilitat.md`).
- Onboarding: la [guia d'enginyeria](obsidian_vault/guies/onboarding-enginyeria.md) recull el recorregut per començar i les fonts de veritat; skill `onboarding-enginyeria` i subagent homònim orienten el flux sense inventar polítiques.

## Mapa del repo

| Directori | Contingut |
|---|---|
| `backend/` | Servei FastAPI: API REST, xat en temps real (WebSocket) i scheduler. Arquitectura hexagonal. |
| `frontend/` | App mòbil React Native + Expo i panell d'administració (React Native Web). |
| `infra/` | Docker Compose, desplegament i CI/CD (GitHub Actions). |
| `obsidian_vault/` | Documentació del projecte com a vault d'Obsidian; context compartit de l'equip i dels agents. |
| `.agents/` | Skills (`.agents/skills/`), subagents (`.agents/agents/`) i scripts (`.agents/scripts/`) per als agents d'IA. |

## Comandes

```bash
node --test .agents/scripts/*.test.mjs     # tests dels scripts
python -m unittest discover -s .agents/skills/estetica-frutiger-cosmo/scripts -p "test_*.py"  # tests dels scripts Python de la skill d'estètica
node .agents/scripts/sync-skills.mjs --check # verifica que .claude/skills/ està sincronitzat
node .agents/scripts/sync-agents.mjs         # genera els subagents natius de cada eina (--check per verificar)
node .agents/scripts/skills-de-tercers.mjs   # quines skills de disseny de tercers tens instal·lades (--json per a màquines)
```

## Context de Taiga

- Projecte: `alexga03-astronomia-pes` (https://tree.taiga.io/project/alexga03-astronomia-pes).
- Llegeix la US i els seus criteris d'acceptació abans de començar.
- Als commits i PR, referencia la US amb la forma `TG-NN` (p. ex. `TG-85`).
