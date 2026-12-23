export interface OperatorContribution {
  readonly capabilities: readonly string[];
  readonly roleGrants: Readonly<Record<string, readonly string[]>>;
}

const read = ["directory:read", "profiles:read", "resources:read", "health:read", "audit:read"];
const manage = [
  ...read,
  "holds:manage",
  "owners:invite",
  "organizations:restore",
  "profiles:write",
  "overrides:write",
  "snapshots:retry",
  "users:block",
  "sessions:revoke",
  "ownership:transfer",
  "workflows:disclose",
];
const owner = [
  ...manage,
  "operators:manage",
  "settings:write",
  "maintenance:manage",
  "organizations:delete",
];

/** Extension grants can only refer to capabilities declared by the same contribution. */
export function operatorRoles(inputs: readonly OperatorContribution[]) {
  const roles = new Map<string, Set<string>>([
    ["Owner", new Set(owner)],
    ["Admin", new Set(manage)],
    ["Support", new Set(read)],
    ["Auditor", new Set(read)],
  ]);
  const known = new Set(owner);
  for (const { capabilities, roleGrants } of inputs) {
    for (const key of capabilities) {
      if (
        !/^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+:[a-z][a-z0-9-]*$/.test(key) ||
        /^(org|project)\./.test(key) ||
        known.has(key)
      ) {
        throw new Error("Invalid or duplicate operator capability");
      }
      known.add(key);
    }
    for (const [name, grants] of Object.entries(roleGrants)) {
      if (!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)) {
        throw new Error("Invalid operator role");
      }
      const role = roles.get(name) ?? new Set<string>();
      for (const key of grants) {
        if (!capabilities.includes(key)) {
          throw new Error("Unknown operator capability");
        }
        role.add(key);
      }
      roles.set(name, role);
    }
  }
  return new Map(
    [...roles].map(([name, grants]) => [name, Object.freeze([...grants].sort())] as const),
  );
}
