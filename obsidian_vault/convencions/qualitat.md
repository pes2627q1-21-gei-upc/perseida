---
titol: "Qualitat del codi i Quality Gate"
tipus: convencio
estat: vigent
data: "2026-12-03"
us: ["TG-85", "TG-34", "TG-35", "TG-194", "TG-342", "TG-359", "TG-664", "TG-101"]
font: "memòria §2.4; .github/workflows/ci.yml (PR #18, PR #24, PR #79, PR #82); frontend/package.json (script typecheck, TG-342); TG-194; TG-359; TG-664 (PR #176, release 0.3.0: Stryker cancel·lat als 60 min, 27/11/2026); job moderation de ci.yml i ruleset de develop (TG-101, 03/12/2026; review de la PR #225); job moderation-image de ci.yml i infra/scripts/test-moderation-image.sh (TG-101, #512, branca feature/TG-101-moderation-imatge, 03/12/2026)"
etiquetes: [convencio, qualitat, ruff, mypy, eslint, sonarqube]
---

# Qualitat del codi i Quality Gate

## Regla

La qualitat es construeix de manera contínua i es fa complir automàticament. Les regles són les mateixes per a tot l'equip: viuen en fitxers de configuració versionats al monorepo (`pyproject.toml`, configuració d'ESLint i de Prettier), es poden executar en local abans de fer commit i la CI les executa obligatòriament a cada PR.

## Anàlisi estàtica

| Àmbit | Eina | Regla |
|---|---|---|
| Backend | `ruff` (linter i formatador) | PEP 8, errors i males pràctiques, ordenació d'imports, complexitat ciclomàtica màxima de 10 per funció |
| Backend | `mypy` en mode estricte | Models de domini, esquemes de dades i serveis de l'API |
| Frontend | ESLint | Regles recomanades per a TypeScript, React i React Hooks |
| Frontend | Prettier | Format unificat |
| Frontend | TypeScript `strict` | Sense tipus implícits ni no verificats |

## CI del backend (implementada)

Des de TG-34, `.github/workflows/ci.yml` executa el job `backend` a cada PR i a cada push cap a `develop` o `main`, amb les mateixes ordres que en local (des de `backend/`): `uv sync --locked`, `uv run ruff check .`, `uv run ruff format --check .`, `uv run mypy .` i `uv run pytest --cov-report=xml:coverage.xml`. L'informe de cobertura es descarrega de l'execució, a *Artifacts*, amb el nom `backend-coverage`.

Des de TG-359 (US #359), la CI afegeix comprovacions bloquejants de cobertura i mutation testing:
- **Cobertura global:** a la CI, el pas de `pytest` executa `uv run pytest --cov-fail-under=80` (falla si la cobertura global és inferior al 80 %; en local es pot verificar amb la mateixa ordre).
- **Cobertura del codi nou:** a les PRs, `diff-cover` compara el diff (`uv run diff-cover coverage.xml --compare-branch=<base real de la PR> --fail-under=90`) i falla si el codi nou no assoleix el 90 %. La base és la real de la PR, que `backend/scripts/pr_base.py` demana a l'API REST: en una PR apilada és la branca pare i no el tronc que dona `github.base_ref` (vegeu [[pr-apilades-amb-gh-stack]]); si l'API falla, s'usa `origin/${{ github.base_ref }}`.
- **Mutation testing al domini:** `uv run python scripts/run_mutmut_diff.py` executa `mutmut` exclusivament sobre els fitxers modificats a `app/domain` respecte a la branca base i exigeix un mutation score ≥ 70 %. Si no s'ha tocat el domini, passa ràpidament.

## CI del frontend (implementada)

Des de TG-35, el mateix workflow executa el job `frontend` a cada PR i a cada push cap a `develop` o `main`, amb les mateixes ordres que en local (des de `frontend/`): `pnpm install --frozen-lockfile`, `pnpm lint` (ESLint amb Prettier), `pnpm typecheck` i `pnpm test --coverage --ci`. Cada ordre és un pas separat perquè es vegi quina falla. L'script de tipus es diu `typecheck` i no `tsc`: `expo-doctor`, que EAS Build executa abans de compilar, avisa quan un script de `package.json` té el nom d'un binari de `node_modules/.bin`. Node (al workflow) i pnpm (a `packageManager` de `frontend/package.json`) estan fixats. L'informe `lcov.info` es descarrega de l'execució, a *Artifacts*, amb el nom `frontend-coverage`. El job no necessita secrets ni serveis.

Des de TG-359 (US #359), s'activen comprovacions de cobertura i mutation testing:
- **Cobertura global:** `pnpm test --coverage --ci` fa complir el `coverageThreshold` del 80 % (línies, sentències, funcions i branques) definit a `jest.config.js`.
- **Mutation testing a la lògica:** `pnpm test:mutation` (`node scripts/run-stryker-diff.mjs`) executa Stryker exclusivament sobre els fitxers de lògica modificats a la PR (`src/**/*.{ts,tsx}`, excloent tests, `.d.ts`, `index.ts` i `src/shared/ui/`) amb llindar `break: 70`. Si no hi ha canvis de lògica, el pas finalitza amb èxit immediatament. En una PR apilada, la base del diff és la branca pare de la PR (l'script la consulta a l'API REST), no el tronc que dona `github.base_ref` (vegeu [[pr-apilades-amb-gh-stack]]). En una PR `release/*` → `main`, la base és `origin/develop` (sense consultar l'API): contra `main` es mutaria tot l'sprint, que ja es va mutar a cada PR `feature/*` → `develop`, i el job passava dels 60 min (176 fitxers a la PR #176, TG-664). Així només es muten els bugfixes fets a la mateixa release.

## CI del servei de moderació (TG-101)

El job `moderation` de `.github/workflows/ci.yml` s'executa a les PR que canvien `infra/moderation/**` o el workflow, i a cada push cap a `develop` o `main`. Des d'`infra/moderation/` fa `uv sync --locked`, `ruff check`, `ruff format --check`, `mypy`, `bandit` (gravetat mitjana o superior), `pip-audit` de les dependències de producció i `pytest` amb cobertura mínima del 80 %; a les PR, a més, `diff-cover` amb mínim del 90 % del codi nou. Els tests usen fakes i no descarreguen cap model. Publica l'artefacte `moderation-coverage`, que el job `sonar` descarrega. No inclou mutation testing.

`moderation` no és al ruleset de `develop`, però bloqueja la fusió a través de `sonar`, que sí que és requerit: si falla o es cancel·la un job del qual depèn (`changes`, `backend`, `frontend`, `moderation` o `moderation-image`), `sonar` s'executa i falla en lloc d'ometre's, perquè un check omès compta com a superat (TG-101, 03/12/2026).

### Imatge Docker (job `moderation-image`)

El job `moderation-image` construeix i prova la imatge de [[moderation]] **sense pesos**:

- `hadolint` sobre `infra/moderation/Dockerfile`, amb `failure-threshold: warning`.
- `bash infra/scripts/test-moderation-image.sh` (sense `--full`): construeix només l'etapa `runtime`. La CI no descarrega cap model; la imatge completa es prova en local amb `--full`.
- `timeout-minutes: 45`.

**Quan s'executa:** a cada push cap a `develop` o `main`, sempre; a les PR, només si canvia algun fitxer de la llista d'admesos del filtre `moderation_image`:

- `infra/moderation/Dockerfile`
- `infra/moderation/.dockerignore`
- `infra/moderation/app/**/*.py`
- `infra/moderation/pyproject.toml`
- `infra/moderation/uv.lock`
- `infra/moderation/MODELS_NOTICE.txt`
- `infra/scripts/test-moderation-image.sh`
- `.github/workflows/ci.yml`

`sonar` en depèn: si `moderation-image` falla o es cancel·la, `sonar` falla.

> [!note] Encara no executat a GitHub
> A 03/12/2026 aquest job no s'ha executat mai a GitHub Actions; no se'n coneix el resultat ni la durada.

## SonarQube Cloud (implementat a TG-194)

El workflow de CI, a cada PR i a cada push cap a `develop` o `main`, executa el job `sonar` després dels jobs `changes`, `backend`, `frontend`, `moderation` i `moderation-image`. Aquest job descarrega els informes de cobertura (`backend/coverage.xml`, `frontend/coverage/lcov.info` i `infra/moderation/coverage.xml`) i executa l'escaneig de SonarQube Cloud amb `-Dsonar.qualitygate.wait=true`. Si el Quality Gate no se supera, el job falla i la PR no es pot fusionar.

- **Organització:** `pes2627q1-21-gei-upc`
- **Projecte:** `pes2627q1-21-gei-upc_perseida`
- **Panell d'accés:** [Panell de SonarQube Cloud](https://sonarcloud.io/project/overview?id=pes2627q1-21-gei-upc_perseida)
- **Token:** El secret `SONAR_TOKEN` als Secrets de GitHub Actions.

### Quality Gate (`perseida`)

Aplicat al codi nou (**New Code**) de cada PR:

- **Fiabilitat (Bugs):** Qualificació **A** (0 bugs nous).
- **Seguretat (Vulnerabilitats):** Qualificació **A** (0 vulnerabilitats noves).
- **Mantenibilitat (Code Smells):** Qualificació **A**.
- **Security Hotspots:** 100 % revisats.
- **Duplicació de línies:** ≤ 3.0 % (excloent del càlcul `frontend/src/shared/theme/colors.ts`: els quatre temes de tokens tenen la mateixa forma per disseny i qualsevol token nou hi compta com a duplicat; TG-650).
- **Cobertura en codi nou:** ≥ 90 % (d'acord amb [[0028-tdd-estricte-i-politica-de-testing-avancada]] i [[testing]]; excloent només components purament visuals: `frontend/src/shared/ui/**`).

### Com interpretar fallades i analitzar línies no cobertes

1. **Navegació a fallades:** Des del fil de la PR, el bot de SonarQube o el check fallit enllaça directament al resum de l'anàlisi.
2. **Línies no cobertes:** Al panell del projecte, entra a la pestanya **Measures** → **Coverage** (o fes clic directament sobre el percentatge vermell de New Code). Clicant sobre cada fitxer s'obre la vista de codi amb franges vermelles a les línies no executades pels tests.
3. **Resolució:** Afegeix les proves unitàries o d'integració que cobreixin les branques/línies assenyalades abans de fer un nou push a la branca de la PR.

### Resolució d'incidències d'informes de cobertura

- **Rutes no resoltes (*Could not resolve path*):** El `coverage.xml` del backend (generat amb pytest-cov sense `relative_files`) i el `frontend/coverage/lcov.info` contenen camins que SonarQube Cloud resol directament des de l'arrel del monorepo.
- **PRs sense canvis a backend o frontend:** El job `sonar` descarrega els informes només si el job corresponent s'ha executat (`if: needs.changes.outputs.<job> == 'true' || github.event_name == 'push'`). Si un job s'ha saltat per manca de canvis, l'informe absent no fa fallar la CI.

Quan falla, l'autor corregeix i torna a pujar. Un fals positiu es marca a SonarQube Cloud amb un comentari que ho justifica i el revisor ho valida; els security hotspots els revisa l'autor i els confirma el revisor.

## Peer review

La plantilla de PR inclou una llista que el revisor valida: arquitectura hexagonal, tests per al codi nou, claredat i nomenclatura, eficiència de les consultes PostgreSQL/PostGIS, absència de secrets, avisos de SonarQube Cloud i actualització del vault. El codi generat amb IA segueix el mateix procés.

## Seguiment

A cada sprint retrospective es revisen les mètriques de SonarQube Cloud (deute tècnic, code smells, duplicació i cobertura) i s'acorden millores.

## Enllaços

- [[testing]]: proves i llindars de cobertura.
- [[definition-of-done]]: el Quality Gate forma part de la DoD.
- [[gitflow]]: protecció de branques que fa obligatòria la CI.
- [[0012-sonarqube-cloud-i-quality-gate]]
- [[0013-uv-i-pnpm-com-a-gestors-de-dependencies]]
