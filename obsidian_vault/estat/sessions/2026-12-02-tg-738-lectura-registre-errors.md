---
titol: "Sessió 2026-12-02: les skills llegeixen el registre d'errors i Codex detecta els subagents (TG-738)"
tipus: sessio
estat: vigent
data: "2026-12-02"
us: ["TG-738"]
font: "Issue TG-738 a Taiga; branca feature/TG-738-registre-errors-skills; documentació oficial de Codex (subagents i skills)"
etiquetes: [sessio, skills, agents, codex]
---

# Sessió 2026-12-02 · Registre d'errors a les skills i subagents de Codex

## Objectiu

Que les skills i els subagents *llegeixin* `estat/errors/` abans d'implementar (no només hi escriguin), valorar `mypy` sobre els tests i fer que Codex CLI detecti els subagents.

## Què s'ha fet

- `implementar-us` (fase 2) i `testing-tdd` (pas 0 i checklist) ordenen consultar `errors-de-testing.base` o fer `grep` per `capa:` i àrea.
- `testing-tdd` i `qa-tester` demanen `uv run mypy .` / `pnpm exec tsc --noEmit -p .` abans del commit `test:` (decisió: sí; vegeu [[2026-12-01-tg-644-espia-de-test-sense-tipus-per-a-mypy]] i [[2026-12-02-tg-728-test-que-no-compila]]).
- `sync-agents.mjs`: els TOML de Codex porten `name`, `description` i `developer_instructions` (format autònom de la documentació actual). S'elimina `sandbox_mode` (Codex l'ignora a l'agent; el read-only es demana per instrucció) i el registre `[agents.X] config_file` de `.codex/config.toml`, que el script esborra en migrar.
- Skills a Codex: no cal canvi; Codex llegeix `.agents/skills` (però no `.claude/skills`).

## Decisions preses

Cap ADR nova: és ajust d'eines dins de [[0021-subagents-agnostics-i-generador]].

## Canvis al vault

- [[2026-12-01-tg-644-espia-de-test-sense-tipus-per-a-mypy]]: `llico: skill`.

## Pendent / següents passos

- [ ] Comprovar a Codex (`/agent`, `/skills`) que es detecten els cinc subagents i les skills; no s'ha pogut executar Codex en aquesta sessió.

## US de Taiga

- TG-738
