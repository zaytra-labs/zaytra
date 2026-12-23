import type { FieldsDef, NestedWhereInput, OrderDirection } from "../types.js";
import type { CursorParams, SeekTransforms } from "./types.js";

type ComparisonOperator = "_lt" | "_gt";

/**
 * Filter operators for cursor values.
 * Uses `unknown` instead of `ScalarValue` since cursor values
 * are serialized/deserialized from JSON and may have any type.
 */
type CursorFilterOperators = {
  _is?: null;
  _isNot?: null;
  _eq?: unknown;
  _lt?: unknown;
  _gt?: unknown;
};

function getComparisonOperator(forward: boolean, order: OrderDirection): ComparisonOperator {
  if (forward) {
    return order === "desc" ? "_lt" : "_gt";
  }
  return order === "desc" ? "_gt" : "_lt";
}

function setPathCondition(
  target: Record<string, unknown>,
  path: string,
  filter: CursorFilterOperators,
): void {
  const segments = path.split(".").filter(Boolean);
  if (segments.length === 0) {
    return;
  }

  let cursor: Record<string, unknown> = target;
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    const existing = cursor[segment];
    // A comparison and its NULL branch may share a prefix. Copy only the path we write.
    const next =
      typeof existing === "object" && existing !== null && !Array.isArray(existing)
        ? { ...existing }
        : {};
    cursor[segment] = next;
    cursor = next;
  }

  cursor[segments[segments.length - 1]] = filter;
}

/** @internal */
export function buildCursorWhereInput<F extends FieldsDef = FieldsDef>(
  params: CursorParams,
  forward: boolean,
  seekTransforms?: SeekTransforms,
  inclusive = false,
  nullAware = false,
  isNotNull: (field: string) => boolean = () => false,
): NestedWhereInput<F> {
  if (!params.seek.length) {
    return {} as NestedWhereInput<F>;
  }

  // Repeating a field in seek (the sort is already by tie-breaker) yields a branch `f = v AND f >
  // v` that is always empty: such a branch only adds an OR and hinders the index range.
  const seek = params.seek.filter(
    (value, index) => params.seek.findIndex((other) => other.field === value.field) === index,
  );
  const orConditions: NestedWhereInput<F>[] = [];

  seek.forEach((seekValue, index) => {
    const condition: Record<string, unknown> = {};

    for (let i = 0; i < index; i++) {
      const previous = seek[i];
      const transform = seekTransforms?.[previous.field];
      const decodedValue = transform ? transform.decode(previous.value) : previous.value;
      setPathCondition(
        condition,
        previous.field,
        nullAware && decodedValue === null ? { _is: null } : { _eq: decodedValue },
      );
    }

    const operator = getComparisonOperator(forward, seekValue.direction);
    const transform = seekTransforms?.[seekValue.field];
    const decodedValue = transform ? transform.decode(seekValue.value) : seekValue.value;
    // A NOT NULL column has no rows with NULL: the `IS NULL` / `IS NOT NULL` branches are not
    // needed for it.
    if (!nullAware || (decodedValue !== null && isNotNull(seekValue.field))) {
      setPathCondition(condition, seekValue.field, { [operator]: decodedValue });
      orConditions.push(condition as NestedWhereInput<F>);
      return;
    }
    // PostgreSQL default order: ASC NULLS LAST / DESC NULLS FIRST.
    const nullsAfter = forward === (seekValue.direction === "asc");
    if (decodedValue === null) {
      if (!nullsAfter) {
        setPathCondition(condition, seekValue.field, { _isNot: null });
        orConditions.push(condition as NestedWhereInput<F>);
      }
    } else {
      const comparison = { ...condition };
      setPathCondition(comparison, seekValue.field, { [operator]: decodedValue });
      orConditions.push(comparison as NestedWhereInput<F>);
      if (nullsAfter) {
        setPathCondition(condition, seekValue.field, { _is: null });
        orConditions.push(condition as NestedWhereInput<F>);
      }
    }
  });

  if (inclusive) {
    const equality: Record<string, unknown> = {};
    for (const value of seek) {
      const transform = seekTransforms?.[value.field];
      const decoded = transform ? transform.decode(value.value) : value.value;
      setPathCondition(equality, value.field, decoded === null ? { _is: null } : { _eq: decoded });
    }
    orConditions.push(equality as NestedWhereInput<F>);
  }
  return { _or: orConditions } as NestedWhereInput<F>;
}
