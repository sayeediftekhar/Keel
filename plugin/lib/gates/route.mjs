// Route gate (D29), a surface tripwire: the agent can't write to a danger-surface path (policy.surfaces)
// until a HEAVY feature ledger has its plan approved (G3 checked, Ship not). Mis-routed work stops at
// its first edit instead of at the PR (keel-rigor). The agent can't open it itself: the ledger gate
// blocks it from checking any gate box. The secrets surface is left to the secrets gate, and
// governance paths (not a surface) to the governance gate; the secrets surface is the one keyed
// `secrets`. Off unless gates.route.mode is "block"; `keel init` writes that into new policies.
// Limits, shared with the governance and ledger gates: a ledger or surface file written by an
// interpreter (`node -e`, `python -c`) or an MCP file tool isn't seen.

import path from 'node:path';
import { matchesAny } from '../glob.mjs';
import { ALLOW, block, expandHome, safe } from './common.mjs';
import { governanceTargets, targetPath } from './governance.mjs';
import { checkedGates } from './ledger.mjs';

/** A ledger that says HEAVY, with G3 approved, not shipped and not parked (`Blocked on: paused`). */
export const openHeavyPlan = (text) => /^\*\*Rigor:\*\*[ \t]*HEAVY\b/m.test(text)
  && checkedGates(text).has('G3') && !checkedGates(text).has('Ship')
  && !/\*\*Blocked on:\*\*[ \t]*paused\b/i.test(text);

/** Is `rel` the project root, or a directory that is or contains the glob's literal prefix? */
function holds(rel, glob) {
  const p = glob.split('*')[0].replace(/\/$/, '');
  return Boolean(p) && (rel === '' || p === rel || p.startsWith(`${rel}/`));
}

/** The surface a target falls under (a directory holding surface paths counts unless exact), or null. */
function surfaceOf(target, exact, cwd, ctx) {
  const real = (p) => safe(() => ctx.env.realpath?.(p), null) ?? p;
  const shown = path.relative(real(ctx.projectDir), real(path.resolve(cwd, expandHome(target))))
    .split(path.sep).join('/');
  const rel = shown.toLowerCase();
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  for (const [name, globs] of Object.entries(ctx.policy.surfaces ?? {})) {
    if (name === 'secrets') continue;
    const low = globs.map((g) => g.toLowerCase());
    if (rel && matchesAny(rel, low)) return { name, rel: shown };
    if (exact) continue;
    // a directory that holds surface paths: by literal prefix, or as the parent of a match (**/x/**)
    if (low.some((g) => holds(rel, g)) || (rel && matchesAny(`${rel}/keel-probe`, low))) {
      return { name, rel: shown || '.' };
    }
  }
  return null;
}

export function route(targets, cwd, ctx) {
  if (ctx.policy.gates.route?.mode !== 'block') return ALLOW;
  for (const t of targets) {
    const hit = targetPath(t) && surfaceOf(targetPath(t), typeof t === 'object' && t.exact, cwd, ctx);
    if (!hit) continue;
    const ledgers = safe(() => ctx.env.ledgers?.(), []) ?? [];
    if (ledgers.some((l) => openHeavyPlan(l.text))) return ALLOW;
    return block('route', `${hit.rel} is on danger surface "${hit.name}". Route first: this work is HEAVY. `
      + 'Start its feature ledger (keel-dev) and get G1-G3 approved by the approver (`keel approve`); '
      + 'surface paths open while a HEAVY ledger has G3 approved and Ship not yet checked.');
  }
  return ALLOW;
}

export function routeBash(cmd, cwd, ctx) {
  const d = route(governanceTargets(cmd), cwd, ctx);
  return d.allow ? null : d;
}
