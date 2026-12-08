// Check-config gate (D27): agents can't weaken the checks that judge their work. An existing lint or
// format config can't be edited, overwritten, moved or deleted, by file tool or by shell. Creating
// one weakens a check too when it is an ignore file, or when it sits beside or below a config of the
// same tool (it overrides that one); a first config for a tool is setup and stays allowed. The
// approver changes a config, in a PR. Not caught: an interpreter writing the file (`node -e`), and a
// tree delete (`rm -r apps/web`) that takes a config with it; the governance gate has the same limits.

import path from 'node:path';
import { matchesAny } from '../glob.mjs';
import { ALLOW, block, expandHome, safe } from './common.mjs';
import { governanceTargets, targetPath } from './governance.mjs';

const JS = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
const RC = ['json', 'json5', 'yaml', 'yml', 'toml', ...JS];
// Per tool: the config file names it reads, ignore files last.
export const CONFIG_FILES = {
  eslint: [...JS.map((e) => `eslint.config.${e}`), '.eslintrc', ...RC.map((e) => `.eslintrc.${e}`), '.eslintignore'],
  prettier: [...JS.map((e) => `prettier.config.${e}`), '.prettierrc', ...RC.map((e) => `.prettierrc.${e}`),
    '.prettierignore'],
  biome: ['biome.json', 'biome.jsonc', '.biome.json', '.biome.jsonc'],
  stylelint: [...JS.map((e) => `stylelint.config.${e}`), '.stylelintrc', ...RC.map((e) => `.stylelintrc.${e}`),
    '.stylelintignore'],
  ruff: ['ruff.toml', '.ruff.toml'],
};
const TOOL_OF = new Map(Object.entries(CONFIG_FILES).flatMap(([tool, names]) => names.map((n) => [n, tool])));
export const CONFIG_DEFAULTS = [...TOOL_OF.keys()].map((n) => `**/${n}`);

/** The policy's list, or the defaults. A lock compiled before D27 has no checkConfig: the gate is on. */
export const configPaths = (policy) => policy.gates.checkConfig?.paths ?? CONFIG_DEFAULTS;
const configMode = (policy) => policy.gates.checkConfig?.mode ?? 'block';

/** gates.checkConfig as given, only when set, so existing locks keep their hash. */
export const normalizeCheckConfig = (c) => (c === undefined ? {} : { checkConfig: { ...c } });

export function checkConfigErrors(c, oneOf, errs) {
  if (c === undefined) return;
  if (!c || typeof c !== 'object' || Array.isArray(c)) { errs.push('gates.checkConfig must be an object'); return; }
  for (const k of Object.keys(c)) if (k !== 'mode' && k !== 'paths') errs.push(`unknown key "gates.checkConfig.${k}"`);
  oneOf(c.mode, ['block', 'off'], 'gates.checkConfig.mode');
  if (c.paths !== undefined && !(Array.isArray(c.paths) && c.paths.every((x) => typeof x === 'string' && x))) {
    errs.push('gates.checkConfig.paths must be an array of path globs');
  }
}

/** Does `rel` (project-relative) exist? Unknown counts as yes: fail closed. */
const exists = (ctx, rel) => safe(() => ctx.env.readFile(path.join(ctx.projectDir, rel)), undefined) !== null;

/** A config of the same tool in this directory or any above it, which a new file would override. */
function overridden(rel, ctx) {
  const tool = TOOL_OF.get(path.posix.basename(rel));
  if (!tool) return null;
  const names = CONFIG_FILES[tool].filter((n) => !n.endsWith('ignore'));
  for (let dir = path.posix.dirname(rel); ; dir = path.posix.dirname(dir)) {
    const hit = names.map((n) => (dir === '.' ? n : `${dir}/${n}`)).find((f) => f !== rel && exists(ctx, f));
    if (hit) return hit;
    if (dir === '.') return null;
  }
}

/** Why writing `target` would weaken a check, or null. Symlinks resolved and case ignored, as governance does. */
function weakens(target, cwd, ctx) {
  const real = (p) => safe(() => ctx.env.realpath?.(p), null) ?? p;
  const rel = path.relative(real(ctx.projectDir), real(path.resolve(cwd, expandHome(target))))
    .split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  if (!matchesAny(rel.toLowerCase(), configPaths(ctx.policy).map((g) => g.toLowerCase()))) return null;
  if (exists(ctx, rel)) return `${rel} configures a check (lint or format)`;
  if (/ignore$/.test(rel)) return `${rel} would exclude files from a check`;
  const over = overridden(rel, ctx);
  return over ? `${rel} would override ${over}` : null;
}

export function checkConfig(targets, cwd, ctx) {
  if (configMode(ctx.policy) !== 'block') return ALLOW;
  for (const t of targets) {
    const why = targetPath(t) && weakens(targetPath(t), cwd, ctx);
    if (why) {
      return block('check-config', `${why}. Fix the code the check flagged instead of changing the check. `
        + 'The approver changes check configs in a PR; gates.checkConfig in keel.policy.json lists them.');
    }
  }
  return ALLOW;
}

export function checkConfigBash(cmd, cwd, ctx) {
  const d = checkConfig(governanceTargets(cmd), cwd, ctx);
  return d.allow ? null : d;
}
