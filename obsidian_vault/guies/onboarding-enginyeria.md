---
titol: "Onboarding d'enginyeria a Perseida"
tipus: guia
estat: vigent
data: "2026-12-14"
us: ["TG-916"]
font: "AGENTS.md; README.ca.md; ADR-0015, ADR-0021 i ADR-0028; convencions i guies enllaçades"
etiquetes: [guia, onboarding, enginyeria, agents]
---

# Onboarding d'enginyeria a Perseida

Aquesta guia ajuda una persona nova a preparar una tasca habitual, trobar les regles vigents i saber on comprovar-les. Les polítiques completes continuen a les seves fonts de veritat enllaçades; aquí n'expliquem el recorregut sense duplicar-les.

## 1. Abans de començar

1. Clona el repositori i llegeix [`AGENTS.md`](../../AGENTS.md), el [README en català](../../README.ca.md) i [[00-index]].
2. Prepara Docker, `uv` i Node.js amb `pnpm`; les versions fixades i els passos d'arrencada són al [README de l'arrel](../../README.ca.md) i als README de `backend/`, `frontend/` i `infra/`.
3. Obre el vault a Obsidian si el fas servir i comença per [[visio-general]], [[arquitectura-fisica]] i [[backend-hexagonal]]. Continua només per les notes que afecten la tasca.
4. Busca la US a Taiga i llegeix-ne la descripció, criteris d'acceptació i subtasques. Comprova la Definition of Ready a [[definition-of-done]]. Si falta un criteri, una API, una decisió o una dada necessària, pregunta a l'equip abans d'implementar-la.

## 2. Tria el context correcte

La prioritat de fonts és ADR acceptada, arquitectura vigent i després README dels directoris. El vault conté l'arquitectura, les decisions i les convencions compartides; la memòria general del projecte és el document compartit de l'equip. `AGENTS.md` concreta els fluxos dels assistents i la configuració versionada concreta les ordres executables.

| Necessites entendre… | Comença aquí |
|---|---|
| Visió global i components | [[visio-general]], [[arquitectura-fisica]] |
| Backend i límits entre capes | [[backend-hexagonal]], README de `backend/` |
| Frontend | [[frontend]], README de `frontend/` |
| Branca, commits i PR | [[gitflow]], [[pr-apilades-amb-gh-stack]] |
| Proves, cobertura i quarantena | [[testing]], [[retroalimentacio-de-testing]], [[proves-e2e]] |
| Lint, tipus, CI i Sonar | [[qualitat]], `.github/workflows/ci.yml` |
| Dades i secrets | [[seguretat]], `.env.example` dels serveis |
| Skills, subagents i responsabilitat | [[assistents-ia]], ADR-0015 i ADR-0021 |
| Definition of Ready/Done | [[definition-of-done]] |

Les pràctiques substituïdes es conserven com a antecedents i es marquen a l'índex o a la nota corresponent; per exemple, ADR-0019 està substituïda per [[0028-tdd-estricte-i-politica-de-testing-avancada]]. No reutilitzis una regla antiga si la font vigent l'ha reemplaçada.

## 3. Walkthrough: una tasca habitual

Exemple: corregir el comportament d'un formulari existent. Els noms són il·lustratius; la US i els fitxers concrets determinen l'abast real.

1. **Aclareix el resultat.** Converteix cada criteri d'acceptació en un resultat observable. Llegeix la pantalla, els components i les proves existents. No inventis textos, contractes o estats absents de la US.
2. **Obre la branca.** Parteix de `develop` amb `feature/TG-NN-descripcio` (o de la branca anterior quan la pila de PR estigui planificada amb `gh stack`). Una branca conté com a màxim una US. Vegeu [[gitflow]].
3. **Comprova eines i convencions.** Reutilitza components i serveis existents. Mira `package.json`, `pyproject.toml`, els README del servei i les notes de convencions. No afegeixis dependències sense necessitat i sense acord.
4. **Escriu primer la prova que falla.** Deriva-la del criteri i verifica que falla per l'assert correcte. Fes-ne un commit `TG-NN test(àmbit): ...` abans del commit de comportament. Després implementa el mínim i refactoritza només amb les proves en verd. És TDD estricte segons [[0028-tdd-estricte-i-politica-de-testing-avancada]].
5. **Verifica amb l'entorn del projecte.** Executa els checks locals i proves amb Docker segons els README i els scripts documentats. Backend: lint, format, mypy i pytest; frontend: lint, typecheck i Jest; canvis d'infraestructura o E2E segueixen les seves guies. No assumeixis que un servei real és disponible ni ometis silenciosament una prova requerida.
6. **Revisa els quality gates.** La CI comprova les portes de cada àrea, cobertura, mutation quan aplica, seguretat i SonarQube Cloud. La DoD i [[qualitat]] descriuen els llindars vigents. Registra les lliçons dels errors de testing amb [[retroalimentacio-de-testing]].
7. **Prepara la PR.** Inclou `TG-NN` al títol, explica el canvi i les dependències, omple la plantilla de PR i marca què has verificat. La PR cap a `develop` necessita CI verda i aprovació d'una altra persona. No facis push, PR ni merge sense autorització de la persona responsable.
8. **Actualitza la memòria.** Si canvies arquitectura o prens una decisió, actualitza les notes afectades abans de fusionar. Per a notes Obsidian segueix [[actualitzacio-del-vault]] i la skill `obsidian-markdown`.

## 4. Què cobreixen les proves

| Tipus | Propòsit | Exemples i font |
|---|---|---|
| Unitària | Regles de domini, serveis amb fakes i components/hooks aïllats | pytest, Jest i RNTL; [[testing]] |
| Integració | Adaptadors, base de dades o Redis reals, i contractes amb serveis externs substituïts | Docker Compose, httpx, respx i stubs; [[testing]] |
| E2E | Flux crític de punta a punta | Playwright per l'admin i Maestro per Android; [[proves-e2e]] |
| Contracte i arquitectura | Esquemes HTTP, OpenAPI i dependències de capes | Schemathesis, còpia d'OpenAPI i import-linter; [[testing]] |
| Mutació | Comprovar que les proves detecten canvis incorrectes | mutmut al domini i Stryker al codi lògic canviat; [[testing]] |
| Seguretat i migracions | Dependències vulnerables, anàlisi estàtica i reversibilitat | bandit, pip-audit, `pnpm audit` i Alembic; [[testing]] |

La CI i els llindars poden evolucionar. Consulta [[qualitat]], [[testing]] i `.github/workflows/ci.yml` en lloc de copiar xifres antigues d'aquesta guia. L'execució local de proves s'ha de fer amb Docker; quan una àrea no documenti encara l'ordre Docker equivalent, registra el buit i pregunta abans d'establir-ne una.

## 5. Treballar amb assistents

- Qualsevol assistent pot ajudar; `AGENTS.md` i el vault són el context compartit.
- La persona autora revisa els canvis, entén el codi de la PR i n'és responsable.
- No comparteixis secrets, tokens, `.env` ni dades personals; no facis push, merge o PR sense que la persona ho hagi demanat.
- Les skills són agnòstiques a `.agents/skills/`; després d'editar-ne una, regenera `.claude/skills/` amb `node .agents/scripts/sync-skills.mjs`.
- Els subagents tenen font única a `.agents/agents/`; després d'editar-ne un, executa `node .agents/scripts/sync-agents.mjs` per generar els formats natius.
- Si falta informació o una decisió, atura't i formula `PREGUNTES PER A L'HUMÀ`; no converteixis una suposició en una política.

## 6. Llacunes documentades

- Les ordres Docker per executar tota la suite unitària local no tenen una única guia comuna; consulta els README dels serveis i acorda l'ordre amb l'equip abans de crear-ne una de nova.
- La cobertura d'una política nova o d'una excepció s'ha d'acordar amb l'equip i registrar a Taiga/vault; aquesta guia no n'aprova cap.
- L'estat real d'una US, del sprint i les assignacions es consulta a Taiga, no s'infereix de la memòria o dels noms de branca.
- Si cal editar la memòria general del projecte, treballa sobre el document compartit autoritzat. Si l'eina no hi té accés, demana una exportació a la persona responsable; el README o el vault no el substitueixen.

## Enllaços

- [[00-index]] i [[llegir-el-vault-com-a-agent]]
- [[arrencada]] i [[definition-of-done]]
- [[gitflow]], [[testing]], [[qualitat]], [[seguretat]], [[assistents-ia]]
- [Skill onboarding-enginyeria](../../.agents/skills/onboarding-enginyeria/SKILL.md)
- [Subagent onboarding-enginyeria](../../.agents/agents/onboarding-enginyeria.md)
