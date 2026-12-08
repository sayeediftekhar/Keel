// keel-ci.mjs workflows (D28): GitHub workflows that run untrusted PR code with write access, grant
// write-all, or expand attacker-controlled event text inside a run: script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { workflowFindings } from '../ci/workflows.mjs';
import { workflowYaml } from '../lib/compile.mjs';
import { normalizePolicy } from '../lib/policy.mjs';
import { qualityFiles } from '../lib/quality.mjs';
import { BASE_POLICY, makeRepo, write } from './helpers.mjs';

const rules = (yml) => workflowFindings('w.yml', yml).map((f) => f.rule);

const PRT = `on:
  pull_request_target:
    types: [opened]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          ref: \${{ github.event.pull_request.head.sha }}
      - run: npm test
`;

test('workflows: pull_request_target or workflow_run checking out the PR code is a finding', () => {
  assert.deepEqual(rules(PRT), ['untrusted-checkout']);
  assert.equal(workflowFindings('w.yml', PRT)[0].line, 10);
  assert.deepEqual(rules(PRT.replace('${{ github.event.pull_request.head.sha }}',
    'refs/pull/${{ github.event.number }}/merge')), ['untrusted-checkout']);
  const wr = 'on:\n  workflow_run:\n    workflows: [ci]\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n'
    + '        with:\n          ref: ${{ github.event.workflow_run.head_sha }}\n';
  assert.deepEqual(rules(wr), ['untrusted-checkout']);
  assert.deepEqual(rules(PRT.replace('pull_request_target', 'pull_request')), [], 'pull_request has no secrets');
  assert.deepEqual(rules(PRT.replace(/ {8}with:\n.*\n/, '')), [], 'the base checkout is trusted code');
});

test('workflows: permissions write-all is a finding, scoped writes are not', () => {
  assert.deepEqual(rules('on: push\npermissions: write-all\njobs: {}\n'), ['write-all']);
  assert.deepEqual(rules('on: push\njobs:\n  a:\n    permissions: "write-all"\n'), ['write-all']);
  assert.deepEqual(rules('on: push\npermissions:\n  contents: write\njobs: {}\n'), []);
});

test('workflows: event text expanded inside run: is script injection; through env: it is safe', () => {
  const inline = 'on: issue_comment\njobs:\n  a:\n    steps:\n      - run: echo "${{ github.event.comment.body }}"\n';
  assert.deepEqual(rules(inline), ['script-injection']);
  const block = 'on: pull_request\njobs:\n  a:\n    steps:\n      - name: greet\n        run: |\n'
    + '          echo hi\n          git checkout ${{ github.head_ref }}\n      - run: echo done\n';
  assert.deepEqual(rules(block), ['script-injection']);
  assert.equal(workflowFindings('w.yml', block)[0].line, 8);
  const viaEnv = 'on: pull_request\njobs:\n  a:\n    steps:\n      - env:\n'
    + '          TITLE: ${{ github.event.pull_request.title }}\n        run: echo "$TITLE"\n';
  assert.deepEqual(rules(viaEnv), []);
  assert.deepEqual(rules('jobs:\n  a:\n    steps:\n      - run: echo ${{ github.event.pull_request.number }}\n'), [],
    'a number is not attacker text');
});

test('workflows: Keel\'s own compiled keel.yml passes', () => {
  const { dir } = makeRepo();
  const y = workflowYaml(dir, normalizePolicy(BASE_POLICY));
  assert.deepEqual(workflowFindings('keel.yml', y), []);
  assert.match(y, /run: node \.keel\/ci\/keel-ci\.mjs workflows\n/);
  assert.ok(qualityFiles(dir, normalizePolicy(BASE_POLICY))['.keel/ci/workflows.mjs']);
});

test('workflows: ci.workflows enters the lock only when set and accepts warn | fail', () => {
  assert.ok(!('workflows' in normalizePolicy(BASE_POLICY).ci));
  assert.equal(normalizePolicy({ ...BASE_POLICY, ci: { workflows: 'fail' } }).ci.workflows, 'fail');
  assert.throws(() => normalizePolicy({ ...BASE_POLICY, ci: { workflows: 'block' } }), /ci\.workflows must be one of/);
});

const CI = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'ci', 'keel-ci.mjs');
test('e2e workflows: warn by default, fail when set; Keel\'s own workflows pass', () => {
  let { dir } = makeRepo(BASE_POLICY, { extraFiles: { '.github/workflows/pr.yml': PRT } });
  let r = spawnSync(process.execPath, [CI, 'workflows'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /::warning file=\.github\/workflows\/pr\.yml,line=10::/);
  const failing = { ...BASE_POLICY, ci: { workflows: 'fail' } };
  ({ dir } = makeRepo(failing, { extraFiles: { '.github/workflows/pr.yml': PRT } }));
  r = spawnSync(process.execPath, [CI, 'workflows'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout);
  write(dir, '.github/workflows/pr.yml', 'on: push\njobs: {}\n');
  r = spawnSync(process.execPath, [CI, 'workflows'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  const keelRoot = path.join(path.dirname(CI), '..', '..');
  for (const f of fs.readdirSync(path.join(keelRoot, '.github/workflows'))) {
    assert.deepEqual(workflowFindings(f, fs.readFileSync(path.join(keelRoot, '.github/workflows', f), 'utf8')), [], f);
  }
});
