---
name: onboarding-enginyeria
description: "Acompanya la incorporació i l'execució de tasques habituals a Perseida: localitza les fonts de veritat, prepara un flux de treball amb TDD estricte, proves Docker, quality gates, seguretat, GitFlow i assistents."
---

# Onboarding d'enginyeria a Perseida

Fes servir aquesta skill quan una persona nova necessiti entendre com començar a contribuir o quan calgui explicar el flux habitual d'una tasca. És agnòstica a l'eina d'assistència.

## Fonts i ordre de lectura

1. Llegeix `AGENTS.md` i `obsidian_vault/00-index.md`.
2. Segueix `.agents/skills/vault-context/SKILL.md`; llegeix només les notes pertinents, començant per `obsidian_vault/guies/onboarding-enginyeria.md`.
3. Llegeix la US i els criteris d'acceptació a Taiga abans de planificar el canvi. L'estat i el sprint es confirmen a Taiga.
4. Per a una regla concreta, prefereix l'ADR acceptada o la convenció vigent enllaçada a l'índex. Configuracions i README donen les ordres reals.
5. El vault és la memòria d'arquitectura i convencions; si una tasca demana editar la memòria general del projecte, modifica el document compartit autoritzat. Si no hi ha accés, demana una exportació; no el substitueixis pel README.

## Flux per a una tasca

1. Confirma abast, criteris observables, dependències i Definition of Ready. Si manca informació, pregunta abans d'editar.
2. Comprova el codi, els tests i les convencions existents; reutilitza'ls i mantén el diff acotat.
3. Treballa a `feature/TG-NN-descripcio`, creada des de `develop` (o la branca anterior d'un stack aprovat). No facis push, PR ni merge sense autorització explícita.
4. Aplica TDD estricte: prova derivada d'un criteri, comprova el vermell pel motiu correcte, commit `test:` i després el canvi mínim. Refactoritza amb les proves en verd. Consulta `testing-tdd` i ADR-0028.
5. Executa la verificació documentada de l'àrea amb Docker per als tests locals. No inventis una ordre Docker absent; identifica el buit i pregunta.
6. Revisa lint, format, tipus, tests, cobertura, mutation, seguretat, migracions, arquitectura i Sonar segons els fitxers afectats i la CI vigent.
7. Actualitza el vault si hi ha una decisió o canvi arquitectònic. Escriu markdown del vault segons `obsidian-markdown` i sincronitza les skills/subagents amb els scripts quan pertoqui.
8. Prepara la PR amb la plantilla `.github/pull_request_template.md`, `TG-NN` al títol i descripció de les comprovacions reals. La fusió requereix les portes de GitFlow.

## Eines i àrees

- Backend: Python, FastAPI, `uv`, PostgreSQL/PostGIS, Redis; arquitectura hexagonal. Consulta `backend/README.ca.md`, `backend-hexagonal` i les skills `backend-*` pertinents.
- Frontend: React Native, Expo, TypeScript, `pnpm`; consulta `frontend/README.ca.md`, la nota `frontend` i les skills `frontend-*` pertinents.
- Infraestructura: Docker Compose i GitHub Actions; consulta `infra/README.ca.md` i `.github/workflows/ci.yml`.
- Proves: unitàries, integració, E2E, contracte, arquitectura, mutation i seguretat. Consulta `obsidian_vault/convencions/testing.md` i `guies/proves-e2e.md`.
- Qualitat i seguretat: consulta `qualitat.md`, `seguretat.md`, les configuracions versionades i la DoD.

## Ús responsable i dubtes

- No exposis secrets, credencials o dades personals. No afegeixis dependències sense comprovar que existeixen i sense seguir la política del repositori.
- La persona que obre la PR revisa i és responsable del contingut.
- Cap assistent inventa criteris, decisions, API, llicències, ordres o polítiques. Si falta informació, atura't i retorna:

```text
PREGUNTES PER A L'HUMÀ
- [pregunta concreta i context mínim]
```

## Alineació

La guia de referència és `obsidian_vault/guies/onboarding-enginyeria.md`; les fonts de política són `AGENTS.md`, les ADR acceptades i les convencions vigents del vault. Si difereixen, assenyala el conflicte i demana que s'actualitzi la font de veritat. No copiïs llindars flotants en aquesta skill.
