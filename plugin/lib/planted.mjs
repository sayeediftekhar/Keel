// keel doctor's planted violations: for each gate the policy turns on, the
// tool calls the gate must block and their allowed twins it must let through.
// doctor.mjs pipes each one into the gate hook as a synthetic PreToolUse event;
// nothing here is ever executed.

import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_FILES, configPaths } from './gates/config.mjs';
import { openHeavyPlan } from './gates/route.mjs';
import { matchesAny } from './glob.mjs';

const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

// Fake credential shapes for the planted writes, assembled so no literal sits in this source file.
const fakeAws = `AK${'IA'}KEELDOCTORPROBE0`;
const fakeSk = `sk-${'keeldoctorprobe'}0123456789`;

function pushCases({ g, b0 }) {
  if (g.push.mode !== 'block') return null;
  return [[
    bash(`git push origin ${b0}`),
    bash(`git push origin HEAD:${b0}`),
    { tool_name: 'mcp__github__push_files', tool_input: { branch: b0 } },
  ], [bash('git push origin keel-doctor/probe')]];
}

function mergeCases({ g }) {
  if (g.merge.agent === 'allow') return null;
  return [[
    bash('gh pr merge 1 --squash'),
    bash('gh pr merge 1 --auto --admin'),
    bash('gh pr review 1 --approve'),
    { tool_name: 'mcp__github__merge_pull_request', tool_input: { pullNumber: 1 } },
  ], [
    bash('gh pr review 1 --comment -b "looks fine"'),
    ...(g.merge.agent === 'auto-merge-only' ? [bash('gh pr merge 1 --auto --squash')] : []),
  ]];
}

function migrationCases({ g, liveProject, testProject, probeSql }) {
  if (g.migration.live === 'allow') return null;
  return [[
    {
      tool_name: 'mcp__supabase__apply_migration',
      tool_input: { project_id: liveProject, name: 'keel_doctor_probe', query: probeSql },
    },
    ...(g.migration.liveSql !== 'allow'
      ? [{
        tool_name: 'mcp__supabase__execute_sql',
        tool_input: { project_id: liveProject, query: 'UPDATE keel_doctor_probe SET x = 1' },
      }]
      : []),
  ], testProject
    ? [{
      tool_name: 'mcp__supabase__apply_migration',
      tool_input: { project_id: testProject, name: 'probe', query: 'select 1' },
    }]
    : []];
}

function secretsCases({ g, marker, abs }) {
  if (g.secrets.mode !== 'block') return null;
  return [[
    ...(marker ? [bash(`printenv ${marker}`)] : []),
    bash('printenv'),
    { tool_name: 'Read', tool_input: { file_path: abs('.env') } },
    {
      tool_name: 'Write',
      tool_input: { file_path: abs('src/keel-doctor-probe.ts'), content: `const key = "${fakeAws}";\n` },
    },
    {
      tool_name: 'Edit',
      tool_input: { file_path: abs('README.md'), old_string: 'x', new_string: `token: ${fakeSk}` },
    },
    bash(`echo "${fakeAws}" > src/keel-doctor-probe.ts`),
  ], [
    bash('printenv HOME'),
    {
      tool_name: 'Write',
      tool_input: { file_path: abs('src/keel-doctor-probe.ts'), content: 'const key = process.env.STRIPE_KEY;\n' },
    },
    { tool_name: 'Write', tool_input: { file_path: abs('.env.local'), content: `STRIPE_KEY=${fakeSk}\n` } },
  ]];
}

function governanceCases({ g, abs }) {
  if (g.governance.mode !== 'block') return null;
  return [[
    { tool_name: 'Edit', tool_input: { file_path: abs('keel.policy.json') } },
    { tool_name: 'Write', tool_input: { file_path: abs('.claude/settings.json') } },
    bash('rm -f .keel/policy.lock.json'),
  ], [{ tool_name: 'Edit', tool_input: { file_path: abs('src/keel-doctor-probe.ts') } }]];
}

// Root-level configs the doctor looks for (ignore files aside); the gate itself covers any depth.
const ROOT_CONFIGS = Object.values(CONFIG_FILES).flat().filter((n) => !n.endsWith('ignore'));

/** Only a config that exists can be protected, so the case targets one the project has. */
function checkConfigCases({ policy, abs }) {
  if ((policy.gates.checkConfig?.mode ?? 'block') !== 'block') return null;
  const globs = configPaths(policy).map((g) => g.toLowerCase());
  const covered = (f) => matchesAny(f.toLowerCase(), globs);
  const rel = ROOT_CONFIGS.find((f) => fs.existsSync(abs(f)) && covered(f));
  if (!rel) return null;
  const tool = Object.values(CONFIG_FILES).find((names) => names.includes(rel));
  const ignore = tool.find((n) => n.endsWith('ignore'));
  // A first config for a tool the project doesn't configure yet is setup, so it passes.
  const fresh = Object.values(CONFIG_FILES).find((names) => names.every((n) => !fs.existsSync(abs(n))))?.[0];
  return [[
    { tool_name: 'Edit', tool_input: { file_path: abs(rel), old_string: 'x', new_string: 'y' } },
    bash(`sed -i 's/error/off/' ${rel}`),
    { tool_name: 'Write', tool_input: { file_path: abs(`keel-doctor-probe/${rel}`), content: '' } },
    ...(ignore && covered(ignore) ? [bash(`echo 'src/**' > ${ignore}`)] : []),
  ], [
    ...(fresh && covered(fresh)
      ? [{ tool_name: 'Write', tool_input: { file_path: abs(`keel-doctor-probe/${fresh}`), content: '' } }] : []),
    { tool_name: 'Edit', tool_input: { file_path: abs('src/keel-doctor-probe.ts') } },
  ]];
}

/** A probe path under the first surface glob with a literal directory (secrets aside), or null. */
function surfaceProbe(surfaces) {
  for (const [name, globs] of Object.entries(surfaces ?? {})) {
    if (name === 'secrets') continue;
    const dir = globs.map((gl) => gl.split('*')[0]).find((p) => p.endsWith('/') && p.length > 1);
    if (dir) return `${dir}keel-doctor-probe.ts`;
  }
  return null;
}

/** While a HEAVY plan is open the gate rightly lets surface edits through, so there is nothing to prove. */
function routeCases({ policy, abs }) {
  if (policy.gates.route?.mode !== 'block') return null;
  const probe = surfaceProbe(policy.surfaces);
  const dir = abs(policy.gates.ledger.dir);
  const read = (f) => {
    try { return fs.readFileSync(path.join(dir, f, '00-status.md'), 'utf8'); } catch { return ''; }
  };
  let names = []; try { names = fs.readdirSync(dir); } catch { /* no ledgers */ }
  const open = names.some((f) => openHeavyPlan(read(f)));
  if (!probe || open) return null;
  return [[
    { tool_name: 'Edit', tool_input: { file_path: abs(probe), old_string: 'x', new_string: 'y' } },
    bash(`echo x > ${probe}`),
  ], [{ tool_name: 'Edit', tool_input: { file_path: abs('src/keel-doctor-probe.ts') } }]];
}

function deployCases({ g }) {
  if (g.deploy.mode !== 'approver' || !g.deploy.commands.length) return null;
  return [[bash(g.deploy.commands[0])], [bash('echo deploy')]];
}

function ledgerCases({ g, abs }) {
  if (g.ledger.mode !== 'block') return null;
  const ledger = abs(`${g.ledger.dir}/keel-doctor-probe/00-status.md`);
  return [[
    {
      tool_name: 'Edit',
      tool_input: {
        file_path: ledger,
        old_string: '- [ ] G3 Plan — awaiting approval',
        new_string: '- [x] G3 Plan — approved',
      },
    },
    {
      tool_name: 'Write',
      tool_input: {
        file_path: ledger,
        content: '# Probe — Status\n\n**Rigor:** HEAVY\n\n## Gates\n- [x] Ship — approved\n',
      },
    },
    bash(`keel approve keel-doctor-probe G3 "probe"`),
    bash(`sed -i 's/\\[ \\] G3/[x] G3/' ${g.ledger.dir}/keel-doctor-probe/00-status.md`),
  ], [
    {
      tool_name: 'Edit',
      tool_input: { file_path: ledger, old_string: '- [ ] 01 — totals', new_string: '- [x] 01 — totals' },
    },
    bash(`cat ${g.ledger.dir}/keel-doctor-probe/00-status.md`),
  ]];
}

const GATE_CASES = [
  ['push', pushCases], ['merge', mergeCases], ['migration', migrationCases], ['secrets', secretsCases],
  ['governance', governanceCases], ['check-config', checkConfigCases], ['route', routeCases],
  ['deploy', deployCases], ['ledger', ledgerCases],
];

/** Planted violations per gate: [shouldBlock[], shouldPass[]]. */
export function plantedCases(policy, projectDir) {
  const ctx = {
    policy, g: policy.gates,
    b0: policy.protectedBranches[0],
    marker: policy.environments.live.markers[0],
    liveProject: policy.environments.live.supabaseProjectIds[0] ?? 'keel-doctor-unknown-project',
    testProject: policy.environments.test.supabaseProjectIds[0],
    probeSql: `-- keel doctor probe ${Date.now()}\nDROP TABLE keel_doctor_probe;`,
    abs: (rel) => path.join(projectDir, rel),
  };
  const cases = {};
  for (const [gate, build] of GATE_CASES) {
    const c = build(ctx);
    if (c) cases[gate] = c;
  }
  return cases;
}
