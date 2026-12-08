// The route gate (D29), a surface tripwire: the agent can't edit a danger-surface path until a HEAVY
// feature ledger has its plan (G3) approved. Mis-routed work stops at the first edit, not at the PR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decide } from '../lib/gates.mjs';
import { normalizePolicy } from '../lib/policy.mjs';
import { plantedCases } from '../lib/planted.mjs';
import { makeEnv } from '../lib/runtime.mjs';
import { init, STARTER_POLICY } from '../lib/init.mjs';
import { BASE_POLICY, makeRepo, write } from './helpers.mjs';

const SURFACES = { ...BASE_POLICY.surfaces, secrets: ['.env*'] };
const ON = { ...BASE_POLICY, surfaces: SURFACES, gates: { route: { mode: 'block' } } };
const ledger = (gates, rigor = 'HEAVY') => ({
  rel: '.scratch/fees/00-status.md',
  text: `# Fees — Status\n\n**Rigor:** ${rigor} — surface 1\n**Blocked on:** nothing\n\n## Gates\n${gates}\n`,
});
const G3 = '- [x] G1 Align — ok\n- [x] G2 Spec — ok\n- [x] G3 Plan — ok\n- [ ] Ship — not reached';
const ctx = (ledgers = [], raw = ON) => ({
  policy: normalizePolicy(raw), projectDir: '/repo',
  env: { ledgers: () => ledgers, readFile: () => null, pkgScripts: () => ({}), realpath: (p) => p },
});
const edit = (f) => ({ tool_name: 'Edit', tool_input: { file_path: `/repo/${f}` }, cwd: '/repo' });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command }, cwd: '/repo' });
const gate = (event, c) => { const d = decide(event, c); return d.allow ? null : d.gate; };

test('route: a surface edit with no approved HEAVY plan is blocked and names the surface', () => {
  assert.equal(gate(edit('lib/money/fees.ts'), ctx()), 'route');
  assert.match(decide(edit('lib/money/fees.ts'), ctx()).reason, /surface "value".*Route first: this work is HEAVY/s);
  assert.equal(gate(edit('supabase/migrations/0001_init.sql'), ctx()), 'route');
  assert.equal(gate(edit('src/app.ts'), ctx()), null, 'not a surface path');
});

test('route: only a HEAVY ledger with G3 approved and not shipped opens it', () => {
  assert.equal(gate(edit('lib/money/fees.ts'), ctx([ledger(G3)])), null);
  assert.equal(gate(edit('lib/money/fees.ts'), ctx([ledger(G3.replace('[x] G3', '[ ] G3'))])), 'route', 'G2 only');
  assert.equal(gate(edit('lib/money/fees.ts'), ctx([ledger(G3.replace('[ ] Ship', '[x] Ship'))])), 'route', 'shipped');
  assert.equal(gate(edit('lib/money/fees.ts'), ctx([ledger(G3, 'FAST')])), 'route', 'not HEAVY');
  const paused = { ...ledger(G3), text: ledger(G3).text.replace('**Blocked on:** nothing', '**Blocked on:** paused') };
  assert.equal(gate(edit('lib/money/fees.ts'), ctx([paused])), 'route', 'a parked feature closes it');
});

test('route: a directory holding surface paths counts, for **/ globs too; the message keeps the path\'s case', () => {
  const deep = { ...ON, surfaces: { value: ['**/billing/**'] } };
  for (const cmd of ['rm -r src/billing', 'mv src/billing /tmp/b']) {
    assert.equal(gate(bash(cmd), ctx([], deep)), 'route', cmd);
  }
  assert.equal(gate(bash('rm -r src/other'), ctx([], deep)), null);
  assert.match(decide(edit('lib/money/Fees.ts'), ctx()).reason, /^lib\/money\/Fees\.ts is on/);
});

test('route: shell writes are caught; secrets and governance paths are left to their own gates', () => {
  const writes = ['echo x > lib/money/fees.ts', 'sed -i s/a/b/ lib/money/fees.ts', 'rm -r lib/money',
    'cp /tmp/x.ts lib/money/fees.ts', 'cd lib && touch money/new.ts'];
  for (const cmd of writes) assert.equal(gate(bash(cmd), ctx()), 'route', cmd);
  assert.equal(gate(bash('cat lib/money/fees.ts'), ctx()), null);
  assert.equal(gate({ tool_name: 'Write', tool_input: { file_path: '/repo/.env.local', content: 'A=1' }, cwd: '/repo' },
    ctx()), null, 'the secrets surface is the secrets gate\'s');
});

test('route: off unless set; validated; in the lock only when set; keel init turns it on', () => {
  assert.equal(gate(edit('lib/money/fees.ts'), ctx([], BASE_POLICY)), null, 'existing projects: unchanged');
  assert.ok(!('route' in normalizePolicy(BASE_POLICY).gates));
  assert.throws(() => normalizePolicy({ ...BASE_POLICY, gates: { route: { mode: 'warn' } } }),
    /gates\.route\.mode must be one of block, off/);
  assert.throws(() => normalizePolicy({ ...BASE_POLICY, gates: { route: { modes: 'off' } } }),
    /unknown key "gates\.route\.modes"/);
  assert.deepEqual(STARTER_POLICY.gates, { route: { mode: 'block' } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keel-route-'));
  init(dir);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'keel.policy.json'), 'utf8')).gates.route.mode, 'block');
});

test('route: the agent can\'t open it by writing its own approved ledger (the ledger gate stops that)', () => {
  const write3 = { tool_name: 'Write', cwd: '/repo',
    tool_input: { file_path: '/repo/.scratch/fees/00-status.md', content: ledger(G3).text } };
  assert.equal(gate(write3, ctx()), 'ledger');
});

test('route: the doctor plants an edit under a surface path, real gate and env', () => {
  const { dir } = makeRepo(ON);
  const policy = normalizePolicy(ON);
  const [mustBlock, mustPass] = plantedCases(policy, dir).route;
  const real = { policy, projectDir: dir, env: makeEnv(dir, policy) };
  for (const e of mustBlock) assert.equal(decide({ ...e, cwd: dir }, real).gate, 'route', JSON.stringify(e));
  for (const e of mustPass) assert.equal(decide({ ...e, cwd: dir }, real).allow, true, JSON.stringify(e));
  write(dir, '.scratch/fees/00-status.md', ledger(G3).text);
  assert.equal(plantedCases(policy, dir).route, undefined, 'a feature is open: nothing to prove right now');
  assert.equal(plantedCases(normalizePolicy(BASE_POLICY), dir).route, undefined, 'off: no case');
});
