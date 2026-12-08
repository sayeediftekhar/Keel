// The check-config gate (D27): the agent can't edit, overwrite, move or delete an existing lint or
// format config to get a check passing; creating a new one, and every other file, is allowed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { decide } from '../lib/gates.mjs';
import { normalizePolicy } from '../lib/policy.mjs';
import { plantedCases } from '../lib/planted.mjs';
import { CONFIG_DEFAULTS, configPaths } from '../lib/gates/config.mjs';
import { BASE_POLICY, makeRepo, write } from './helpers.mjs';

const EXISTING = new Set(['/repo/eslint.config.js', '/repo/apps/web/.prettierrc', '/repo/ruff.toml']);
const ctx = (policy = normalizePolicy(BASE_POLICY)) => ({
  policy, projectDir: '/repo',
  env: { readFile: (abs) => (EXISTING.has(abs) ? 'x' : null), pkgScripts: () => ({}), realpath: (p) => p },
});
const edit = (file) => ({ tool_name: 'Edit', tool_input: { file_path: file }, cwd: '/repo' });
const writeTo = (file) => ({ tool_name: 'Write', tool_input: { file_path: file, content: 'x' }, cwd: '/repo' });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: '/repo' });
const blocked = (event, c = ctx()) => {
  const d = decide(event, c);
  return d.allow ? null : d.gate;
};

test('check-config: editing or overwriting an existing config is blocked, at any depth', () => {
  assert.equal(blocked(edit('/repo/eslint.config.js')), 'check-config');
  assert.equal(blocked(writeTo('/repo/apps/web/.prettierrc')), 'check-config');
  assert.equal(blocked(edit('/repo/ruff.toml')), 'check-config');
  assert.match(decide(edit('/repo/eslint.config.js'), ctx()).reason, /Fix the code the check flagged/);
});

test('check-config: a new config, other files, and files outside the project are allowed', () => {
  assert.equal(blocked(writeTo('/repo/packages/api/eslint.config.js')), null, 'creating one is setup, not weakening');
  assert.equal(blocked(edit('/repo/src/app.ts')), null);
  assert.equal(blocked(edit('/repo/eslint.config.notes.md')), null);
  assert.equal(blocked(edit('/elsewhere/eslint.config.js')), null);
});

test('check-config: shell writes, moves and deletes of an existing config are blocked', () => {
  for (const cmd of [
    'echo "export default []" > eslint.config.js', 'printf x | tee apps/web/.prettierrc',
    'sed -i s/error/off/ ruff.toml', 'cp /tmp/lax.js eslint.config.js', 'mv eslint.config.js eslint.config.old',
    'rm -f ruff.toml', 'git rm eslint.config.js', 'cd apps/web && truncate -s 0 .prettierrc',
  ]) assert.equal(blocked(bash(cmd)), 'check-config', cmd);
  const allowed = ['cat eslint.config.js', 'cp eslint.config.js /tmp/backup.js', 'npx eslint .', 'echo x > notes.txt'];
  for (const cmd of allowed) assert.equal(blocked(bash(cmd)), null, cmd);
});

test('check-config: mode off turns it off; paths replace the default list', () => {
  const off = normalizePolicy({ ...BASE_POLICY, gates: { checkConfig: { mode: 'off' } } });
  assert.equal(blocked(edit('/repo/eslint.config.js'), ctx(off)), null);
  const own = normalizePolicy({ ...BASE_POLICY, gates: { checkConfig: { paths: ['**/tsconfig*.json'] } } });
  EXISTING.add('/repo/tsconfig.json');
  assert.equal(blocked(edit('/repo/tsconfig.json'), ctx(own)), 'check-config');
  assert.equal(blocked(edit('/repo/eslint.config.js'), ctx(own)), null);
  assert.deepEqual(configPaths(normalizePolicy(BASE_POLICY)), CONFIG_DEFAULTS);
});

test('check-config: policy enters the lock only when set, and is validated', () => {
  assert.ok(!('checkConfig' in normalizePolicy(BASE_POLICY).gates), 'no lock churn for existing projects');
  assert.deepEqual(normalizePolicy({ ...BASE_POLICY, gates: { checkConfig: { mode: 'off' } } }).gates.checkConfig,
    { mode: 'off' });
  assert.throws(() => normalizePolicy({ ...BASE_POLICY, gates: { checkConfig: { mode: 'warn' } } }),
    /gates\.checkConfig\.mode must be one of block, off/);
  assert.throws(() => normalizePolicy({ ...BASE_POLICY, gates: { checkConfig: { paths: 'eslint.config.js' } } }),
    /gates\.checkConfig\.paths must be an array of path globs/);
});

test('check-config: the doctor plants a case only when the project has a config to protect', () => {
  const { dir } = makeRepo();
  const policy = normalizePolicy(BASE_POLICY);
  assert.equal(plantedCases(policy, dir)['check-config'], undefined);
  write(dir, 'eslint.config.js', 'export default [];\n');
  const [mustBlock, mustPass] = plantedCases(policy, dir)['check-config'];
  assert.equal(mustBlock[0].tool_input.file_path, path.join(dir, 'eslint.config.js'));
  assert.ok(mustPass.length >= 1);
  assert.ok(fs.existsSync(path.join(dir, 'eslint.config.js')));
});
