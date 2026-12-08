// keel.policy.json → ci: the values the compiled workflow and the CI checks read.

/** Defaults for the original keys; the later ones only when set, so older locks keep their hash (D24, D26, D28). */
export function normalizeCi(ci) {
  return {
    node: String(ci?.node ?? '20'),
    install: ci?.install ?? null,
    postgres: Boolean(ci?.postgres),
    phantom: ci?.phantom ?? 'warn',
    ...Object.fromEntries(['walk', 'dupes', 'workflows'].filter((k) => ci?.[k] !== undefined).map((k) => [k, ci[k]])),
    ...(ci?.checksOn === 'code-changes' ? { checksOn: 'code-changes' } : {}),
  };
}

/** ci.node goes into generated YAML, so it must look like a version; the rest are enums. */
export function ciErrors(ci, oneOf, errs) {
  if (ci?.node !== undefined && !/^[0-9]+(\.[0-9x]+)*$/.test(String(ci.node))) {
    errs.push('ci.node must be a version like "20"');
  }
  oneOf(ci?.checksOn, ['all', 'code-changes'], 'ci.checksOn');
  for (const k of ['phantom', 'walk', 'dupes', 'workflows']) oneOf(ci?.[k], ['warn', 'fail'], `ci.${k}`);
}
