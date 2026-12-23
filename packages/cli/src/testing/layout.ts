import type { LayoutClassification, SurfaceOperation, UnitKind } from "./types.js";

const KEBAB_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const SERVICE_CATEGORIES = new Set([
  "graphql/queries",
  "graphql/mutations",
  "graphql/subscriptions",
  "ops/queries",
  "ops/mutations",
  "workflows",
  "schedules",
  "http",
  "browser",
]);

const APP_CATEGORIES = new Set([
  "graphql/queries",
  "graphql/mutations",
  "graphql/subscriptions",
  "workflows",
  "schedules",
  "http",
  "capabilities",
  "browser",
]);

/** Converts camelCase, PascalCase, dot/colon/slash identifiers to canonical kebab-case slugs. */
export function toKebabCase(input: string): string {
  const normalized = input
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return normalized || "operation";
}

/** Converts an operation identifier to PascalCase for GraphQL document filenames. */
export function toPascalCase(input: string): string {
  return toKebabCase(input)
    .split("-")
    .filter(Boolean)
    .map((segment) => segment.charAt(0).toUpperCase() + segment.slice(1))
    .join("");
}

/**
 * Computes the canonical E2E test file path for a public surface operation:
 *
 * - `e2e/tests/services/<service>/graphql/{queries,mutations,subscriptions}/<slug>.spec.ts`
 * - `e2e/tests/services/<service>/ops/{queries,mutations}/<slug>.spec.ts`
 * - `e2e/tests/services/<service>/workflows/<slug>.spec.ts`
 * - `e2e/tests/services/<service>/schedules/<slug>.spec.ts`
 * - `e2e/tests/services/<service>/http/<group-slug>.spec.ts`
 * - `e2e/tests/apps/<code>/{graphql/...,workflows,schedules,http,capabilities}/<slug>.spec.ts`
 */
export function canonicalTestPath(
  operation: Pick<SurfaceOperation, "kind" | "unitKind" | "unitName" | "name" | "group">,
): string {
  const bucket = operation.unitKind === "app" ? "apps" : "services";
  const prefix = `e2e/tests/${bucket}/${operation.unitName}`;

  switch (operation.kind) {
    case "graphql:admin:query":
      return `${prefix}/graphql/queries/${toKebabCase(operation.name)}.spec.ts`;
    case "graphql:admin:mutation":
      return `${prefix}/graphql/mutations/${toKebabCase(operation.name)}.spec.ts`;
    case "graphql:admin:subscription":
      return `${prefix}/graphql/subscriptions/${toKebabCase(operation.name)}.spec.ts`;
    case "graphql:ops:query":
      return `${prefix}/ops/queries/${toKebabCase(operation.name)}.spec.ts`;
    case "graphql:ops:mutation":
      return `${prefix}/ops/mutations/${toKebabCase(operation.name)}.spec.ts`;
    case "workflow":
      return `${prefix}/workflows/${toKebabCase(operation.name)}.spec.ts`;
    case "schedule":
      return `${prefix}/schedules/${toKebabCase(operation.name)}.spec.ts`;
    case "http":
      return `${prefix}/http/${toKebabCase(operation.group || operation.name)}.spec.ts`;
    case "app:capability":
      return `${prefix}/capabilities/${toKebabCase(operation.group || operation.name)}.spec.ts`;
  }
}

/** Canonical GraphQL operation document path under `e2e/queries/`. */
export function canonicalQueryPath(operation: Pick<SurfaceOperation, "unitName" | "name">): string {
  return `e2e/queries/${operation.unitName}/${toPascalCase(operation.name)}.gql`;
}

export interface KnownUnits {
  readonly services: ReadonlySet<string>;
  readonly apps: ReadonlySet<string>;
}

/**
 * Classifies an E2E test path relative to the project root against the canonical layout rules.
 * Legacy migration files under `e2e/tests/v.1/` are classified separately as `legacy`.
 */
export function classifyE2eTestPath(
  relativePath: string,
  knownUnits?: KnownUnits,
): LayoutClassification {
  const normalized = relativePath.replaceAll("\\", "/");
  if (!normalized.startsWith("e2e/tests/") || !normalized.endsWith(".spec.ts")) {
    return {
      status: "invalid",
      reason: "E2E test files must live under e2e/tests/ and end with .spec.ts",
    };
  }

  const tail = normalized.slice("e2e/tests/".length);
  const segments = tail.split("/");

  if (segments[0] === "v.1") {
    return {
      status: "legacy",
      reason: "Legacy e2e/tests/v.1/ layout; migrate to e2e/tests/{services,apps,platform}/",
    };
  }

  if (segments[0] === "platform") {
    if (segments.length !== 2) {
      return {
        status: "invalid",
        reason: "Platform E2E files must use e2e/tests/platform/<name>.spec.ts",
      };
    }
    const slug = segments[1]!.slice(0, -".spec.ts".length);
    if (!KEBAB_SLUG.test(slug)) {
      return {
        status: "invalid",
        reason: `Platform E2E filename '${segments[1]}' must be kebab-case`,
      };
    }
    return { status: "canonical", scope: "platform", slug };
  }

  if (segments[0] !== "services" && segments[0] !== "apps") {
    return {
      status: "invalid",
      reason: "Top-level directory under e2e/tests/ must be services/, apps/, or platform/",
    };
  }

  const scope: UnitKind = segments[0] === "apps" ? "app" : "service";
  const unitName = segments[1];
  if (!unitName || !KEBAB_SLUG.test(unitName)) {
    return {
      status: "invalid",
      reason: `Missing or invalid ${scope} name in '${normalized}'`,
    };
  }

  if (knownUnits) {
    const allowed = scope === "app" ? knownUnits.apps : knownUnits.services;
    if (!allowed.has(unitName)) {
      return {
        status: "invalid",
        reason: `Unknown ${scope} '${unitName}' (expected one of: ${[...allowed].toSorted().join(", ")})`,
      };
    }
  }

  // Apps allow a top-level lifecycle.spec.ts in addition to categorized directories.
  if (scope === "app" && segments.length === 3 && segments[2] === "lifecycle.spec.ts") {
    return {
      status: "canonical",
      scope: "app",
      unitName,
      category: "lifecycle",
      slug: "lifecycle",
    };
  }

  if (segments.length < 4 || segments.length > 5) {
    return {
      status: "invalid",
      reason: `Expected e2e/tests/${segments[0]}/${unitName}/<category>/<operation>.spec.ts`,
    };
  }

  const filename = segments.at(-1)!;
  const slug = filename.slice(0, -".spec.ts".length);
  if (!KEBAB_SLUG.test(slug)) {
    return {
      status: "invalid",
      reason: `E2E filename '${filename}' must be kebab-case`,
    };
  }

  const category = segments.slice(2, -1).join("/");
  const validCategories = scope === "app" ? APP_CATEGORIES : SERVICE_CATEGORIES;
  if (!validCategories.has(category)) {
    return {
      status: "invalid",
      reason: `Unsupported category '${category}' for ${scope} '${unitName}'; allowed: ${[...validCategories].join(", ")}`,
    };
  }

  return {
    status: "canonical",
    scope,
    unitName,
    category,
    slug,
  };
}
