import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { syncAgents } from './sync-agents.mjs';

const OLD_BLOCK = [
  '# BEGIN generated agents (sync-agents.mjs)',
  '[agents.backend]',
  'description = "Backend expert"',
  'config_file = "agents/backend.toml"',
  '',
  '# END generated agents (sync-agents.mjs)',
  '',
].join('\n');

function withRepo(files, fn) {
  const root = mkdtempSync(join(tmpdir(), 'codex-sync-'));
  try {
    mkdirSync(join(root, '.agents/agents'), { recursive: true });
    writeFileSync(join(root, '.agents/agents/backend.md'), '---\nname: backend\ndescription: Backend expert\naccess: write\n---\n\nWork.\n');
    writeFileSync(join(root, '.agents/agents/reviewer.md'), '---\nname: reviewer\ndescription: Reviewer\naccess: read-only\n---\n\nReview.\n');
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('el TOML de Codex porta name, description i developer_instructions (format autònom)', () =>
  withRepo({}, (root) => {
    syncAgents({ root });
    const agent = readFileSync(join(root, '.codex/agents/backend.toml'), 'utf8');
    assert.match(agent, /^name = "backend"$/m);
    assert.match(agent, /^description = "Backend expert"$/m);
    assert.match(agent, /^developer_instructions = """$/m);
    assert.doesNotMatch(agent, /sandbox_mode/);
    assert.doesNotMatch(agent, /config_file/);
  }));

test("a Codex el read-only es demana per instrucció (el sandbox s'hereta de la sessió)", () =>
  withRepo({}, (root) => {
    syncAgents({ root });
    const reviewer = readFileSync(join(root, '.codex/agents/reviewer.toml'), 'utf8');
    assert.match(reviewer, /developer_instructions = """\nNo modifiquis cap fitxer/);
    const backend = readFileSync(join(root, '.codex/agents/backend.toml'), 'utf8');
    assert.doesNotMatch(backend, /No modifiquis cap fitxer/);
  }));

test('no genera ni toca .codex/config.toml si no hi ha registre antic', () =>
  withRepo({ '.codex/config.toml': 'model = "custom"\n' }, (root) => {
    syncAgents({ root });
    assert.equal(readFileSync(join(root, '.codex/config.toml'), 'utf8'), 'model = "custom"\n');
    assert.deepEqual(syncAgents({ root, check: true }).changed, []);
  }));

test('migra: elimina el bloc generat antic i conserva la configuració manual', () =>
  withRepo({ '.codex/config.toml': `model = "custom"\n\n${OLD_BLOCK}` }, (root) => {
    assert.ok(syncAgents({ root, check: true }).changed.includes('.codex/config.toml'));
    syncAgents({ root });
    const contents = readFileSync(join(root, '.codex/config.toml'), 'utf8');
    assert.match(contents, /model = "custom"/);
    assert.doesNotMatch(contents, /agents\.backend|BEGIN generated/);
    assert.deepEqual(syncAgents({ root, check: true }).changed, []);
  }));

test('migra: esborra config.toml si només tenia el bloc generat', () =>
  withRepo({ '.codex/config.toml': OLD_BLOCK }, (root) => {
    syncAgents({ root });
    assert.ok(!existsSync(join(root, '.codex/config.toml')));
  }));
