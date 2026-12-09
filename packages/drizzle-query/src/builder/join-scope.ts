import { InvalidFilterError } from "../errors.js";
import type { Join, ObjectSchema } from "../schema.js";
import { resolveScalarPath } from "../subquery.js";
import { prepareWhere, type PreparedPredicate, type PreparedWhere } from "./prepare-where.js";

/** Resolved scope of a single relation: additional pairs and the condition for `ON`. */
export type ResolvedJoinScope = {
  /** Owner column → target column, in `composite` format. */
  pairs: Array<{ field: string; column: string }>;
  where?: PreparedWhere;
};

const EMPTY_SCOPE: ResolvedJoinScope = Object.freeze({ pairs: [] }) as ResolvedJoinScope;
const resolved = new WeakMap<Join, ResolvedJoinScope>();

/**
 * Resolves the service-defined correlation pairs and the scope `where` of a single relation.
 *
 * The condition is written into `ON` and rendered in the scope of the relation target, so target
 * fields, logical operators and one-to-many relations are allowed in it. Nested single relations
 * and `_exists` / `_in` subqueries are not allowed: `ON` cannot reference tables joined later.
 */
export function resolveJoinScope(
  owner: ObjectSchema,
  fieldName: string,
  join: Join,
): ResolvedJoinScope {
  if (!join.on && join.where === undefined) {
    return EMPTY_SCOPE;
  }
  const cached = resolved.get(join);
  if (cached) {
    return cached;
  }

  const target = join.schema();
  const path = `${fieldName}.join`;
  const pairs = Object.entries(join.on ?? {})
    .toSorted(([a], [b]) => Number(a > b) - Number(a < b))
    .map(([targetField, ownerField]) => {
      resolveScalarPath(target, targetField, `${path}.on.${targetField}`, true);
      resolveScalarPath(owner, ownerField, `${path}.on.${targetField}`, true);
      return {
        field: owner.getField(ownerField)!.column,
        column: target.getField(targetField)!.column,
      };
    });

  let where: PreparedWhere | undefined;
  if (join.where !== undefined && join.where !== null) {
    const source = join.source?.() ?? { schema: target, identity: target };
    where = prepareWhere(join.where, source);
    assertScopePredicates(where, `${path}.where`);
    if (where.predicates.length === 0) {
      where = undefined;
    }
  }

  const result: ResolvedJoinScope = { pairs, ...(where ? { where } : {}) };
  resolved.set(join, result);
  return result;
}

function assertScopePredicates(where: PreparedWhere, path: string): void {
  for (const predicate of where.predicates) {
    assertScopePredicate(predicate, path);
  }
}

function assertScopePredicate(predicate: PreparedPredicate, path: string): void {
  switch (predicate.kind) {
    case "field":
    case "relation":
      return;
    case "_and":
    case "_or":
    case "_not":
      for (const item of predicate.items) {
        assertScopePredicates(item, path);
      }
      return;
    case "join":
      throw new InvalidFilterError(
        `${path}.${predicate.field}`,
        "Join scope cannot reference nested single relations",
      );
    case "exists":
    case "membership":
      throw new InvalidFilterError(path, "Join scope cannot contain subquery descriptors");
  }
}
