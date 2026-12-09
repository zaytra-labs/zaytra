import { deploymentMode, type Environment, type RuntimeRole } from "@zaytra/service-config";

/** Where the variable is required: environments (or the `live` mode) and runtime roles. */
export interface EnvRequirement {
  readonly environments: "all" | readonly (Environment | "live" | "sandbox")[];
  readonly roles?: "all" | readonly RuntimeRole[];
}

export interface EnvSpec {
  readonly kind: "string" | "secret";
  readonly required?: boolean | EnvRequirement;
  readonly default?: string;
  /** Value outside live environments when the variable is not set. */
  readonly devDefault?: string;
  readonly minLength?: number;
}

type EnvOptions = Omit<EnvSpec, "kind">;

export const env = {
  string: (options: EnvOptions = {}): EnvSpec => ({ kind: "string", ...options }),
  secret: (options: EnvOptions = {}): EnvSpec => ({ kind: "secret", ...options }),
};

export class EnvValidationError extends Error {
  constructor(service: string, problems: readonly string[]) {
    super(`Service "${service}" environment is invalid: ${problems.join("; ")}`);
    this.name = "EnvValidationError";
  }
}

function requirementApplies(
  required: EnvSpec["required"],
  environment: string,
  roles: readonly string[],
): boolean {
  if (!required) {
    return false;
  }
  if (required === true) {
    return true;
  }
  const environments = required.environments;
  const environmentMatches =
    environments === "all" ||
    environments.includes(environment as Environment) ||
    environments.includes(deploymentMode(environment));
  const rolesMatch =
    !required.roles || required.roles === "all" || required.roles.some((r) => roles.includes(r));
  return environmentMatches && rolesMatch;
}

/**
 * Reads the service's declared variables. The error lists all missing variables at once:
 * the service fails at startup rather than on first access.
 */
export function resolveServiceEnv(
  service: string,
  specs: Readonly<Record<string, EnvSpec>>,
  context: {
    readonly environment: string;
    readonly roles: readonly string[];
    readonly source?: NodeJS.ProcessEnv;
  },
): Record<string, string | undefined> {
  const source = context.source ?? process.env;
  const live = deploymentMode(context.environment) === "live";
  const problems: string[] = [];
  const values: Record<string, string | undefined> = {};
  for (const [name, spec] of Object.entries(specs)) {
    const raw = source[name]?.trim() || undefined;
    const value = raw ?? (!live ? spec.devDefault : undefined) ?? spec.default;
    if (value === undefined) {
      if (requirementApplies(spec.required, context.environment, context.roles)) {
        problems.push(`${name} is required`);
      }
    } else if (spec.minLength !== undefined && value.length < spec.minLength) {
      problems.push(`${name} must contain at least ${spec.minLength} characters`);
    }
    values[name] = value;
  }
  if (problems.length > 0) {
    throw new EnvValidationError(service, problems);
  }
  return values;
}
