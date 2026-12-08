// keel-ci.mjs walk and dupes (D24): a session with no memory reaches the task ledger in two reads,
// docs/INDEX.md stays a pointer table, and no term is defined in two always-on, law or glossary docs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  mdRefs, walkReach, walkProblems, indexProblems, dupeProblems, definitions, INDEX_MAX_ROWS,
} from '../ci/docs.mjs';
import { workflowYaml } from '../lib/compile.mjs';
import { init } from '../lib/init.mjs';
import { normalizePolicy, loadLock } from '../lib/policy.mjs';
import { objectSha } from '../lib/hash.mjs';
import { qualityFiles } from '../lib/quality.mjs';
import { BASE_POLICY, makeRepo, write } from './helpers.mjs';

const reader = (files) => (rel) => (Object.hasOwn(files, rel) ? files[rel] : null);
const LEDGER = '.scratch/invoices/00-status.md';
const ENTRY = '# Project\n\n| Authority | Path |\n|---|---|\n| Living state | CONTEXT.md |\n\n@docs/INDEX.md\n';
const INDEX_OK = '# Docs index\n\nA pointer table.\n\n| Topic | File |\n|---|---|\n| Schema | docs/schema.md |\n';

test('mdRefs: backticked paths, table cells and @imports; ./ and URL slashes are dropped', () => {
  const refs = mdRefs('See `./docs/a.md`.\n| x | CONTEXT.md |\n@docs/INDEX.md\nhttps://example.com/b.md\n' +
    'Active ledger: `.scratch/f/00-status.md`\nREADME.mdx is not one');
  assert.deepEqual(refs.sort(), ['.scratch/f/00-status.md', 'CONTEXT.md', 'docs/INDEX.md', 'docs/a.md',
    'example.com/b.md'].sort());
});

test('walk: the ledger named in CONTEXT.md is two reads away (CLAUDE.md and its imports are free)', () => {
  const files = {
    'CLAUDE.md': ENTRY, 'docs/INDEX.md': INDEX_OK, 'CONTEXT.md': `Active ledger: \`${LEDGER}\`\n`, [LEDGER]: '# s',
  };
  const { reads } = walkReach(reader(files));
  assert.equal(reads.get('CLAUDE.md'), 0);
  assert.equal(reads.get('docs/INDEX.md'), 0, 'an @import is loaded with the entry file');
  assert.equal(reads.get('CONTEXT.md'), 1);
  assert.equal(reads.get(LEDGER), 2);
  assert.deepEqual(walkProblems(reader(files), [LEDGER]), []);
});

test('walk: a ledger nobody names, or one three reads deep, is a finding', () => {
  const unnamed = { 'CLAUDE.md': ENTRY, 'CONTEXT.md': 'Current phase: build\n', [LEDGER]: '# s' };
  assert.match(walkProblems(reader(unnamed), [LEDGER]).join('\n'), /None of the 1 task ledger\(s\).*2 reads/);
  const deep = {
    'CLAUDE.md': ENTRY, 'CONTEXT.md': 'See `docs/state.md`.\n', 'docs/state.md': 'See `docs/more.md`.\n',
    'docs/more.md': `\`${LEDGER}\`\n`, [LEDGER]: '# s',
  };
  assert.equal(walkProblems(reader(deep), [LEDGER]).length, 1);
  assert.deepEqual(walkProblems(reader({ 'CLAUDE.md': ENTRY }), []), [], 'no ledger yet: nothing to reach');
});

test('walk: AGENTS.md alone is an entry file; no entry file at all is a finding', () => {
  const files = { 'AGENTS.md': `Active ledger: \`${LEDGER}\`\n`, [LEDGER]: '# s' };
  assert.deepEqual(walkProblems(reader(files), [LEDGER]), []);
  assert.match(walkProblems(reader({ [LEDGER]: '# s' }), [LEDGER])[0], /No entry file/);
});

test('walk: docs/INDEX.md is a pointer table: prose after it, a long intro or too many rows are findings', () => {
  assert.deepEqual(indexProblems(INDEX_OK), []);
  assert.deepEqual(indexProblems(`${INDEX_OK}<!-- a note -->\n\n## Another area\n| A | b.md |\n`), []);
  assert.match(indexProblems(`${INDEX_OK}\nAll amounts are stored in paisa.\n`)[0], /docs\/INDEX\.md:9 is prose/);
  assert.match(indexProblems(`# I\n${'Line.\n'.repeat(6)}| T | F |\n|---|---|\n`)[0], /6 lines of prose/);
  const rows = Array.from({ length: INDEX_MAX_ROWS + 1 }, (_, i) => `| t${i} | f${i}.md |`).join('\n');
  assert.match(indexProblems(`| Topic | File |\n|---|---|\n${rows}\n`)[0], /31 rows/);
});

test('dupes: the paisa/taka near-miss, one term defined in two files, is caught with both locations', () => {
  const problems = dupeProblems({
    'CONTEXT.md': '# CONTEXT\n\n**Amount** — an integer count of paisa.\n',
    'LAWS.md': '# Laws\n\n1. **Amount:** stored in taka, two decimals.\n',
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /"Amount" is defined in CONTEXT\.md:3 and LAWS\.md:3\. One fact, one home/);
});

test('dupes: what is not a definition is ignored', () => {
  const files = {
    'GLOSSARY.md': '**<Term>**: placeholder\n**Tenant**: an organization\n**Tenant** — said twice, one file\n',
    'CONTEXT.md': [
      'A **Tenant** is mentioned mid-line.', '**Why:** a label, not a term', '```', '**Tenant**: in a fence', '```',
      '<!-- **Tenant**: in a comment -->', '**Tenant** has no separator after it',
    ].join('\n'),
    'CLAUDE.md': '# >>> keel-v2 arbiter >>>\n**Tenant**: Keel\'s own block\n# <<< keel-v2 arbiter <<<\n',
  };
  assert.deepEqual(dupeProblems(files), []);
  assert.deepEqual(definitions(files).get('tenant').where, [
    { file: 'GLOSSARY.md', line: 2 }, { file: 'GLOSSARY.md', line: 3 },
  ]);
});

test('walk and dupes: a fresh `keel init` scaffold passes both', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'keel-docs-'));
  init(dir);
  const read = (rel) => { try { return fs.readFileSync(path.join(dir, rel), 'utf8'); } catch { return null; } };
  assert.deepEqual(walkProblems(read, []), []);
  const files = {};
  for (const f of ['CLAUDE.md', 'CONTEXT.md', 'LAWS.md', 'GLOSSARY.md']) files[f] = read(f);
  assert.deepEqual(dupeProblems(files), []);
  assert.equal(walkReach(read).reads.get('CONTEXT.md'), 1, 'the Tier-1 authorities table routes to CONTEXT.md');
});

test('policy: ci.walk and ci.dupes enter the lock only when set, accept only warn | fail', () => {
  const p = normalizePolicy(BASE_POLICY);
  assert.ok(!('walk' in p.ci) && !('dupes' in p.ci), 'unset: absent, so keel-ci.mjs reads warn');
  assert.equal(normalizePolicy({ ...BASE_POLICY, ci: { dupes: 'fail' } }).ci.dupes, 'fail');
  assert.equal(normalizePolicy({ ...BASE_POLICY, ci: { walk: 'warn' } }).ci.walk, 'warn');
  assert.throws(() => normalizePolicy({ ...BASE_POLICY, ci: { walk: 'block' } }), /ci\.walk must be one of warn, fail/);
});

// alpha.5 wrote ci.walk/ci.dupes defaults into every normalized policy, so every lock compiled
// before it failed loadLock ("changed since the lock was built") and its gates ran in strict
// fallback mode until a recompile. A new default must not change an existing lock's hash.
const ALPHA4_BASE_SHA = '23d7bf20be7f7864d24646d5bf0b808180f56a84495e03e459deccbafcf452ee';

test('no lock churn: BASE_POLICY normalizes to the hash 3.0.0-alpha.4 recorded', () => {
  assert.equal(objectSha(normalizePolicy(BASE_POLICY)), ALPHA4_BASE_SHA,
    'a change that alters every lock needs a decision, a migration note and a new constant here');
});

test('no lock churn: a lock built before D24 still loads, so its gates keep the project policy', () => {
  const { dir } = makeRepo();
  const lockPath = path.join(dir, '.keel/policy.lock.json');
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  for (const k of ['walk', 'dupes']) delete lock.policy.ci[k];
  lock.policySha256 = objectSha(lock.policy);
  fs.writeFileSync(lockPath, JSON.stringify(lock));
  assert.equal(loadLock(dir).state, 'ok');
});

test('compile: the workflow runs walk and dupes, and docs.mjs ships beside keel-ci.mjs', () => {
  const { dir } = makeRepo();
  const policy = normalizePolicy(BASE_POLICY);
  const y = workflowYaml(dir, policy);
  assert.match(y, /run: node \.keel\/ci\/keel-ci\.mjs walk\n/);
  assert.match(y, /run: node \.keel\/ci\/keel-ci\.mjs dupes\n/);
  assert.equal(qualityFiles(dir, policy)['.keel/ci/docs.mjs'],
    fs.readFileSync(new URL('../ci/docs.mjs', import.meta.url), 'utf8'));
});

// End to end: the real script in a compiled repo.
const CI = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'ci', 'keel-ci.mjs');
const DUPED = { 'CONTEXT.md': '**Amount** — paisa\n', 'LAWS.md': '**Amount**: taka\n' };

test('e2e dupes: warn mode prints a warning and passes; fail mode fails', () => {
  let { dir } = makeRepo(BASE_POLICY, { extraFiles: DUPED });
  let r = spawnSync(process.execPath, [CI, 'dupes'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /::warning::"Amount" is defined in CONTEXT\.md:1 and LAWS\.md:1/);
  ({ dir } = makeRepo({ ...BASE_POLICY, ci: { dupes: 'fail' } }, { extraFiles: DUPED }));
  r = spawnSync(process.execPath, [CI, 'dupes'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /::error::"Amount"/);
});

test('e2e walk: an unnamed ledger warns; naming it in CONTEXT.md clears it', () => {
  const { dir } = makeRepo(BASE_POLICY, { extraFiles: { 'CLAUDE.md': ENTRY, [LEDGER]: '# s', 'CONTEXT.md': '#\n' } });
  let r = spawnSync(process.execPath, [CI, 'walk'], { cwd: dir, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /::warning::None of the 1 task ledger/);
  write(dir, 'CONTEXT.md', `Active ledger: \`${LEDGER}\`\n`);
  r = spawnSync(process.execPath, [CI, 'walk'], { cwd: dir, encoding: 'utf8' });
  assert.match(r.stdout, /reaches the task in 2 reads or fewer/);
});
