// Gates that enter the lock only when a project sets them (D27, D29), so adding one never changes an
// existing lock's hash. Absent, each gate applies its own default (check-config on, route off).

const OPTIONAL = { checkConfig: ['mode', 'paths'], route: ['mode'] };

/** The optional gates as given, only those set. */
export function normalizeOptionalGates(g) {
  return Object.fromEntries(Object.keys(OPTIONAL).filter((k) => g[k] !== undefined).map((k) => [k, { ...g[k] }]));
}

export function optionalGateErrors(g, oneOf, errs) {
  for (const [k, keys] of Object.entries(OPTIONAL)) {
    const c = g[k];
    if (c === undefined) continue;
    if (!c || typeof c !== 'object' || Array.isArray(c)) { errs.push(`gates.${k} must be an object`); continue; }
    for (const f of Object.keys(c)) if (!keys.includes(f)) errs.push(`unknown key "gates.${k}.${f}"`);
    oneOf(c.mode, ['block', 'off'], `gates.${k}.mode`);
  }
  const p = g.checkConfig?.paths;
  if (p !== undefined && !(Array.isArray(p) && p.every((x) => typeof x === 'string' && x))) {
    errs.push('gates.checkConfig.paths must be an array of path globs');
  }
}
