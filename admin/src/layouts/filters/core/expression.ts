import type { FilterLink, FilterScalar } from "./types";

/**
 * Field condition: an object of operators (`{ _gt: 100 }`) or a field value for a where-input without
 * operator objects (`{ enabled: true }`).
 */
export type LeafCondition =
  { readonly [operator: string]: unknown } | FilterScalar | readonly FilterScalar[];

/** Node condition: a single condition or an `_or` of conditions on the same field. */
export type NodeCondition = LeafCondition | { _or: LeafCondition[] };

/**
 * Node of the filter's intermediate representation. The final `where` is built from nodes only by
 * `compileFilterExpr`.
 */
export interface FilterNode {
  /** List relations from the root, each expanded into `_some`: ["members", "roles"]. */
  scope: string[];
  /** List relation expanded into `_none` instead of `_some`; always the last in `scope`. */
  negated?: string;
  /**
   * The last `scope` relation in `membership` mode: the node is checked by a separate `_some` and is not
   * merged with other nodes of this relation.
   */
  membership?: boolean;
  /** Path from the last scope element to the field: ["organization", "id"]. */
  path: string[];
  /**
   * Field condition. Absent only for the "Exists" / "Does not exist" operators of a list relation: then `path`
   * is empty and the node checks that an element exists.
   */
  condition?: NodeCondition;
  /** Wrap the condition in `_not`: negation of a single relation or a scalar field. */
  not?: boolean;
}

export type FilterExpr =
  | { kind: "token"; node: FilterNode }
  | { kind: "raw"; condition: Record<string, unknown> }
  | { kind: "and" | "or"; items: FilterExpr[] };

/** Limit on the number of AND groups on one level after expanding OR. */
export const MAX_AND_GROUPS = 16;

/**
 * `logical` means the condition cannot be expressed as a flat object for an API without `_and`, `_or` and `_not`.
 */
export type FilterExpressionErrorKind = "andGroups" | "limit" | "value" | "logical";

/** The filter cannot be sent: the value is invalid or the expression is too complex. */
export class FilterExpressionError extends Error {
  constructor(
    readonly kind: FilterExpressionErrorKind,
    message: string,
    /** Filter with an invalid value. */
    readonly filterId?: string,
  ) {
    super(message);
    this.name = "FilterExpressionError";
  }
}

const QUANTIFIERS = new Set(["_some", "_every", "_none"]);

/**
 * Parses a filter schema path in dot notation with explicit quantifiers:
 * `members._some.roles._some.organization.id` → scope `["members", "roles"]`,
 * path `["organization", "id"]`. A list relation is allowed only before single relations and fields.
 */
export function parseFilterPath(payloadKey: string): Pick<FilterNode, "scope" | "path"> {
  const segments = payloadKey.split(".");
  const scope: string[] = [];
  const path: string[] = [];
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    const next = segments[index + 1];
    if (!segment || segment.startsWith("_")) {
      throw new Error(`Invalid filter path "${payloadKey}": unexpected "${segment}"`);
    }
    if (next !== undefined && QUANTIFIERS.has(next)) {
      if (next !== "_some") {
        throw new Error(`Invalid filter path "${payloadKey}": only _some is allowed`);
      }
      if (path.length > 0) {
        throw new Error(`Invalid filter path "${payloadKey}": list relation after a field path`);
      }
      scope.push(segment);
      index++;
      continue;
    }
    path.push(segment);
  }
  return { scope, path };
}

function assertValidNode(node: FilterNode): void {
  if (node.negated !== undefined && node.negated !== node.scope.at(-1)) {
    throw new Error(`Negated relation "${node.negated}" must be the last scope relation`);
  }
  if (node.not && node.negated !== undefined) {
    throw new Error("Filter node cannot combine not and negated");
  }
  if (node.not && node.condition === undefined) {
    throw new Error("Filter node with not requires a condition");
  }
  if (node.membership && node.scope.length === 0) {
    throw new Error("Membership filter node requires a list relation");
  }
  if (node.condition === undefined && node.path.length > 0) {
    throw new Error("Filter node without a condition cannot have a field path");
  }
}

export interface FilterExprEntry {
  node?: FilterNode;
  condition?: Record<string, unknown>;
  /** Connective with the previous element; ignored for the first one. */
  link?: FilterLink;
}

/**
 * A list of filters with connectives into an expression: AND binds tighter than OR, so the result is an OR of
 * AND groups.
 */
export function buildFilterExpr(entries: FilterExprEntry[]): FilterExpr | undefined {
  const groups: FilterExpr[][] = [];
  entries.forEach(({ node, condition, link }, index) => {
    const token: FilterExpr = node
      ? { kind: "token", node }
      : { kind: "raw", condition: condition! };
    if (index === 0 || link === "or") {
      groups.push([token]);
    } else {
      groups[groups.length - 1].push(token);
    }
  });
  const items = groups.map((group) =>
    group.length === 1 ? group[0] : ({ kind: "and", items: group } as const),
  );
  if (items.length === 0) {
    return undefined;
  }
  return items.length === 1 ? items[0] : { kind: "or", items };
}

// ---- Compilation ----

type WhereObject = Record<string, unknown>;

/** A leaf of the current level or the expression of an `element` child relation. */
type Item =
  { kind: "atom"; fragment: WhereObject } | { kind: "block"; rel: string; expr: FilterExpr };

type Lifted = Item | { kind: "and" | "or"; children: Lifted[] };

function isPlainObject(value: unknown): value is WhereObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Objects with keys in alphabetical order: identical conditions produce an identical string. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (!isPlainObject(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

const keyOf = (value: unknown) => JSON.stringify(canonical(value));

/** Unique values in a deterministic order. */
function sortedUnique<T>(values: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const value of values) {
    byKey.set(keyOf(value), value);
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, value]) => value);
}

function nest(path: string[], condition: unknown): WhereObject {
  if (path.length === 0) {
    if (!isPlainObject(condition)) {
      throw new Error("Filter condition without a field path must be an object");
    }
    return condition;
  }
  return path.reduceRight<unknown>(
    (inner, segment) => ({ [segment]: inner }),
    condition,
  ) as WhereObject;
}

function isOrCondition(condition: NodeCondition): condition is { _or: LeafCondition[] } {
  return isPlainObject(condition) && Object.keys(condition).length === 1 && "_or" in condition;
}

/** Node condition inside its last element. */
function renderCondition(node: FilterNode): WhereObject {
  if (node.condition === undefined) {
    return {};
  }
  const rendered = isOrCondition(node.condition)
    ? { _or: sortedUnique(node.condition._or.map((item) => nest(node.path, item))) }
    : nest(node.path, node.condition);
  return node.not ? { _not: rendered } : rendered;
}

/** The level at which the node is a standalone atom. */
function homeLength(node: FilterNode): number {
  return node.negated !== undefined || node.membership ? node.scope.length - 1 : node.scope.length;
}

function renderAtom(node: FilterNode, level: number): WhereObject {
  const inner = renderCondition(node);
  if (homeLength(node) === node.scope.length) {
    return inner;
  }
  const rel = node.scope[level];
  return { [rel]: { [node.negated !== undefined ? "_none" : "_some"]: inner } };
}

function lift(expr: FilterExpr, level: number): Lifted {
  if (expr.kind === "raw") {
    return { kind: "atom", fragment: expr.condition };
  }
  if (expr.kind === "token") {
    const { node } = expr;
    return homeLength(node) === level
      ? { kind: "atom", fragment: renderAtom(node, level) }
      : { kind: "block", rel: node.scope[level], expr };
  }
  const children = expr.items.map((item) => lift(item, level));
  const first = children[0];
  // A node whose leaves all lie in one child relation is a single block of that relation.
  if (
    first?.kind === "block" &&
    children.every((child) => child.kind === "block" && child.rel === first.rel)
  ) {
    return {
      kind: "block",
      rel: first.rel,
      expr: {
        kind: expr.kind,
        items: children.map((child) => (child as Extract<Item, { kind: "block" }>).expr),
      },
    };
  }
  return { kind: expr.kind, children };
}

function tooManyGroups(count: number): never {
  throw new FilterExpressionError(
    "andGroups",
    `Filter expands into ${count} AND groups, the limit is ${MAX_AND_GROUPS}`,
  );
}

/** OR of AND groups. */
function toDnf(tree: Lifted): Item[][] {
  if (tree.kind === "atom" || tree.kind === "block") {
    return [[tree]];
  }
  if (tree.kind === "or") {
    const groups = tree.children.flatMap(toDnf);
    if (groups.length > MAX_AND_GROUPS) {
      tooManyGroups(groups.length);
    }
    return groups;
  }
  let groups: Item[][] = [[]];
  for (const child of tree.children) {
    const childGroups = toDnf(child);
    if (groups.length * childGroups.length > MAX_AND_GROUPS) {
      tooManyGroups(groups.length * childGroups.length);
    }
    groups = groups.flatMap((group) => childGroups.map((other) => [...group, ...other]));
  }
  return groups;
}

function hasQuantifier(value: WhereObject): boolean {
  return Object.keys(value).some((key) => QUANTIFIERS.has(key));
}

/**
 * Combines conditions of one level with AND without losing conditions. Keys of logical operators and
 * quantifiers, as well as matching field operators, are not merged.
 */
function tryMerge(target: WhereObject, source: WhereObject): WhereObject | null {
  const result: WhereObject = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (!(key in result)) {
      result[key] = value;
      continue;
    }
    const current = result[key];
    if (
      key.startsWith("_") ||
      !isPlainObject(current) ||
      !isPlainObject(value) ||
      hasQuantifier(current) ||
      hasQuantifier(value)
    ) {
      return null;
    }
    const merged = tryMerge(current, value);
    if (!merged) {
      return null;
    }
    result[key] = merged;
  }
  return result;
}

function mergeFragments(fragments: WhereObject[]): WhereObject {
  const byKey = new Map<string, WhereObject[]>();
  for (const fragment of sortedUnique(fragments)) {
    const keys = Object.keys(fragment);
    if (keys.length === 0) {
      continue;
    }
    // An atom and a block always start with a single key.
    const key = keys.length === 1 ? keys[0] : keyOf(keys);
    byKey.set(key, [...(byKey.get(key) ?? []), fragment]);
  }
  let base: WhereObject = {};
  const conjuncts: WhereObject[] = [];
  for (const group of byKey.values()) {
    const merged = group.reduce<WhereObject | null>(
      (acc, fragment) => (acc ? tryMerge(acc, fragment) : null),
      {},
    );
    if (merged) {
      const combined = tryMerge(base, merged);
      if (combined) {
        base = combined;
      } else {
        conjuncts.push(merged);
      }
    } else {
      conjuncts.push(...group);
    }
  }
  return conjuncts.length > 0 ? { ...base, _and: sortedUnique(conjuncts) } : base;
}

function compileLevel(expr: FilterExpr, level: string[]): WhereObject {
  const groups = toDnf(lift(expr, level.length)).map((items) => {
    const fragments: WhereObject[] = [];
    const blocks = new Map<string, FilterExpr[]>();
    for (const item of items) {
      if (item.kind === "atom") {
        fragments.push(item.fragment);
      } else {
        blocks.set(item.rel, [...(blocks.get(item.rel) ?? []), item.expr]);
      }
    }
    for (const [rel, exprs] of blocks) {
      const inner = exprs.length === 1 ? exprs[0] : { kind: "and" as const, items: exprs };
      fragments.push({ [rel]: { _some: compileLevel(inner, [...level, rel]) } });
    }
    return mergeFragments(fragments);
  });
  const unique = sortedUnique(groups);
  // An empty group is true: OR with it is true as well.
  if (unique.length === 1 || unique.some((group) => Object.keys(group).length === 0)) {
    return unique.length === 1 ? unique[0] : {};
  }
  return { _or: unique };
}

function assertValidExpr(expr: FilterExpr): void {
  if (expr.kind === "token") {
    assertValidNode(expr.node);
  } else if (expr.kind === "raw") {
    return;
  } else {
    expr.items.forEach(assertValidExpr);
  }
}

/**
 * Builds `where` from the expression by the single-element rule: all conditions on a relation in
 * `element` mode refer to one of its elements, OR between levels is expanded into branches, and
 * `membership` and `_none` nodes are checked separately. Equivalent expressions give the same result.
 *
 * @throws FilterExpressionError if, after expanding OR, a level has more than `MAX_AND_GROUPS` groups.
 */
export function compileFilterExpr(expr: FilterExpr): WhereObject {
  assertValidExpr(expr);
  return canonical(compileLevel(expr, [])) as WhereObject;
}
