// Check-config gate (D27): agents can't weaken the checks that judge their work. An existing lint or
// format config can't be edited, overwritten, moved or deleted, by file tool or by shell; creating a
// new one is setup and stays allowed. The approver changes a config, in a PR.

import path from 'node:path';
import { matchesAny } from '../glob.mjs';
import { ALLOW, block, expandHome, safe } from './common.mjs';
import { governanceTargets, targetPath } from './governance.mjs';

// ESLint, Prettier, Biome, Stylelint and Ruff config and ignore files, at any depth (monorepos).
export const CONFIG_DEFAULTS = [
  '**/eslint.config.*', '**/.eslintrc', '**/.eslintrc.*', '**/.eslintignore',
  '**/prettier.config.*', '**/.prettierrc', '**/.prettierrc.*', '**/.prettierignore',
  '**/biome.json', '**/biome.jsonc', '**/.biome.json', '**/.biome.jsonc',
  '**/stylelint.config.*', '**/.stylelintrc', '**/.stylelintrc.*', '**/.stylelintignore',
  '**/ruff.toml', '**/.ruff.toml',
];

/** The policy's list, or the defaults. A lock compiled before D27 has no checkConfig: the gate is on. */
export const configPaths = (policy) => policy.gates.checkConfig?.paths ?? CONFIG_DEFAULTS;
const configMode = (policy) => policy.gates.checkConfig?.mode ?? 'block';

/** gates.checkConfig as given, only when set, so existing locks keep their hash. */
export const normalizeCheckConfig = (c) => (c === undefined ? {} : { checkConfig: { ...c } });

export function checkConfigErrors(c, oneOf, errs) {
  oneOf(c?.mode, ['block', 'off'], 'gates.checkConfig.mode');
  const p = c?.paths;
  if (p !== undefined && !(Array.isArray(p) && p.every((x) => typeof x === 'string' && x))) {
    errs.push('gates.checkConfig.paths must be an array of path globs');
  }
}

/** Project-relative path of an existing protected config, or null. Unknown existence counts as existing. */
function protectedConfig(target, cwd, ctx) {
  const abs = path.resolve(cwd, expandHome(target));
  const rel = path.relative(ctx.projectDir, abs).split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!matchesAny(rel.toLowerCase(), configPaths(ctx.policy).map((g) => g.toLowerCase()))) return null;
  return safe(() => ctx.env.readFile(abs), undefined) === null ? null : rel;
}

export function checkConfig(targets, cwd, ctx) {
  if (configMode(ctx.policy) !== 'block') return ALLOW;
  for (const t of targets) {
    const hit = targetPath(t) && protectedConfig(targetPath(t), cwd, ctx);
    if (hit) {
      return block('check-config', `${hit} configures a check (lint or format). Fix the code the check flagged `
        + 'instead of changing the check. The approver changes this file in a PR; gates.checkConfig in '
        + 'keel.policy.json lists the protected files.');
    }
  }
  return ALLOW;
}

export function checkConfigBash(cmd, cwd, ctx) {
  const d = checkConfig(governanceTargets(cmd), cwd, ctx);
  return d.allow ? null : d;
}
