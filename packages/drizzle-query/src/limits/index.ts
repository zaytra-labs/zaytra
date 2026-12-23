/**
 * Limits of a user-provided `where`.
 *
 * The module does not depend on Drizzle: Admin imports it via `@zaytra/drizzle-query/limits` and
 * validates the built `where` with the same values as the server.
 */

/** Maximum number of field conditions in `where`. */
export const MAX_WHERE_CONDITIONS = 100;
/** Maximum number of values in a single `_in` / `_notIn`. */
export const MAX_IN_VALUES = 100;
/** Maximum number of `_and` / `_or` / `_not` logical nodes. */
export const MAX_LOGICAL_NODES = 50;
/** Maximum nesting depth of `_and` / `_or` / `_not`. */
export const MAX_LOGICAL_DEPTH = 6;
/** Maximum subquery depth (`maxSubqueryDepth`). */
export const MAX_SUBQUERY_DEPTH = 5;

export type WhereLimits = {
  maxConditions: number;
  maxInValues: number;
  maxLogicalNodes: number;
  maxLogicalDepth: number;
};

export const WHERE_LIMITS: Readonly<WhereLimits> = Object.freeze({
  maxConditions: MAX_WHERE_CONDITIONS,
  maxInValues: MAX_IN_VALUES,
  maxLogicalNodes: MAX_LOGICAL_NODES,
  maxLogicalDepth: MAX_LOGICAL_DEPTH,
});

export type WhereLimitKind = "conditions" | "inValues" | "logicalNodes" | "logicalDepth";

export type WhereLimitViolation = {
  limit: WhereLimitKind;
  /** The allowed value. */
  max: number;
  /** The actual value at which the check stopped. */
  actual: number;
  /** Path of the node in `where`, for example `where.subtasks._some.id._in`. */
  path: string;
};

export type WhereStats = {
  conditions: number;
  logicalNodes: number;
  logicalDepth: number;
  maxInValues: number;
};

const LOGICAL_LIST_KEYS = new Set(["_and", "_or"]);
const IN_OPERATORS = new Set(["_in", "_notIn"]);
/** Values of these keys are opaque subquery descriptors. */
const DESCRIPTOR_KEYS = new Set(["_exists", "_notExists"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const trustedNodes = new WeakSet<object>();

/**
 * Marks a service-built condition as trusted: the limit check does not traverse it.
 * The mark is bound to the object, so a copy of the condition is considered user-provided again.
 * Pass an `_and` wrapper around a user-provided `where` via `scope` instead of marking it.
 */
export function trusted<T extends object>(where: T): T {
  trustedNodes.add(where);
  return where;
}

export function isTrusted(where: unknown): boolean {
  return typeof where === "object" && where !== null && trustedNodes.has(where);
}

class LimitExceeded {
  constructor(readonly violation: WhereLimitViolation) {}
}

/**
 * Computes the characteristics of `where` without knowing the schema.
 *
 * - Each field operator counts as a condition (`{ estimate: { _gt, _lt } }` is two conditions), as
 *   does each `field: value` shorthand. `null` / `undefined` values are not counted, except for
 *   `_is` / `_isNot`.
 * - Each non-empty `_and`, `_or`, `_not` key counts as a logical node.
 * - Depth is the largest number of logical nodes on a path from the root, including paths through
 *   relations.
 * - The `_some`, `_every`, `_none` quantifiers and nested relations are not logical nodes.
 */
export function collectWhereStats(where: unknown): WhereStats {
  const stats: WhereStats = { conditions: 0, logicalNodes: 0, logicalDepth: 0, maxInValues: 0 };
  walk(where, "where", 0, stats, undefined);
  return stats;
}

/** Returns the first limit violation or `null`. */
export function checkWhereLimits(
  where: unknown,
  limits: Partial<WhereLimits> = {},
): WhereLimitViolation | null {
  const resolved: WhereLimits = { ...WHERE_LIMITS, ...limits };
  const stats: WhereStats = { conditions: 0, logicalNodes: 0, logicalDepth: 0, maxInValues: 0 };
  try {
    walk(where, "where", 0, stats, resolved);
  } catch (error) {
    if (error instanceof LimitExceeded) {
      return error.violation;
    }
    throw error;
  }
  return null;
}

function exceed(limit: WhereLimitKind, max: number, actual: number, path: string): never {
  throw new LimitExceeded({ limit, max, actual, path });
}

function walk(
  node: unknown,
  path: string,
  depth: number,
  stats: WhereStats,
  limits: WhereLimits | undefined,
  active = new Set<object>(),
): void {
  // Cyclic input is rejected while preparing where; here it is only not traversed again.
  if (!isRecord(node) || active.has(node) || trustedNodes.has(node)) {
    return;
  }
  active.add(node);
  try {
    walkRecord(node, path, depth, stats, limits, active);
  } finally {
    active.delete(node);
  }
}

function walkRecord(
  node: Record<string, unknown>,
  path: string,
  depth: number,
  stats: WhereStats,
  limits: WhereLimits | undefined,
  active: Set<object>,
): void {
  for (const key of Object.keys(node)) {
    const value = node[key];
    const keyPath = `${path}.${key}`;
    if (value === undefined || value === null) {
      if ((key === "_is" || key === "_isNot") && value === null) {
        countCondition(stats, limits, keyPath);
      }
      continue;
    }
    if (LOGICAL_LIST_KEYS.has(key) || key === "_not") {
      const list = Array.isArray(value) ? value : [];
      const items = key === "_not" ? [value] : list;
      stats.logicalNodes++;
      if (limits && stats.logicalNodes > limits.maxLogicalNodes) {
        exceed("logicalNodes", limits.maxLogicalNodes, stats.logicalNodes, keyPath);
      }
      const nextDepth = depth + 1;
      if (nextDepth > stats.logicalDepth) {
        stats.logicalDepth = nextDepth;
      }
      if (limits && nextDepth > limits.maxLogicalDepth) {
        exceed("logicalDepth", limits.maxLogicalDepth, nextDepth, keyPath);
      }
      items.forEach((item, index) =>
        walk(
          item,
          key === "_not" ? keyPath : `${keyPath}[${index}]`,
          nextDepth,
          stats,
          limits,
          active,
        ),
      );
      continue;
    }
    if (DESCRIPTOR_KEYS.has(key)) {
      continue;
    }
    if (key.startsWith("_") && !isQuantifier(key)) {
      // Field operator.
      countCondition(stats, limits, keyPath);
      if (IN_OPERATORS.has(key) && Array.isArray(value)) {
        if (value.length > stats.maxInValues) {
          stats.maxInValues = value.length;
        }
        if (limits && value.length > limits.maxInValues) {
          exceed("inValues", limits.maxInValues, value.length, keyPath);
        }
      }
      continue;
    }
    if (isRecord(value)) {
      // An operator object, a nested single relation, or quantifiers of a one-to-many relation.
      walk(value, keyPath, depth, stats, limits, active);
      continue;
    }
    if (typeof value === "object" && !(value instanceof Date) && !Array.isArray(value)) {
      // An opaque descriptor or a reference: not a user condition.
      continue;
    }
    countCondition(stats, limits, keyPath);
  }
}

function isQuantifier(key: string): boolean {
  return key === "_some" || key === "_every" || key === "_none";
}

function countCondition(stats: WhereStats, limits: WhereLimits | undefined, path: string): void {
  stats.conditions++;
  if (limits && stats.conditions > limits.maxConditions) {
    exceed("conditions", limits.maxConditions, stats.conditions, path);
  }
}

const LIMIT_LABELS: Record<WhereLimitKind, string> = {
  conditions: "Too many field conditions",
  inValues: "Too many values in _in",
  logicalNodes: "Too many logical operators",
  logicalDepth: "Logical operators are nested too deeply",
};

export function formatWhereLimitViolation(violation: WhereLimitViolation): string {
  return `${LIMIT_LABELS[violation.limit]}: ${violation.actual} > ${violation.max} at ${violation.path}`;
}
