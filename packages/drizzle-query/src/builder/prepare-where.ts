import { InvalidFilterError, JoinDepthExceededError, UnknownFieldError } from "../errors.js";
import { isOperator, validateFilterValue, type OperatorKey } from "../operators.js";
import type { ObjectSchema } from "../schema.js";
import { classifyFieldFilter } from "../where-context.js";
import { MAX_SUBQUERY_DEPTH } from "../limits/index.js";
import {
  isManyRelationQuantifier,
  transformFieldFilter,
  type ManyRelationQuantifier,
  type ManyRelationScope,
  type WhereFieldMapperScope,
} from "../where-transform.js";
import {
  copyRuntimeInput,
  getDescriptor,
  getOuterRef,
  isPlainRecord,
  resolveScalarPath,
  type QuerySource,
} from "../subquery.js";

export type PreparedSubquery = {
  source: QuerySource;
  select?: string;
  where: PreparedWhere;
  correlate: { local: string; outer: string }[];
};
export type PreparedPredicate =
  | { kind: "field"; field: string; operator: OperatorKey; value: unknown }
  | { kind: "membership"; field: string; operator: "_in" | "_notIn"; query: PreparedSubquery }
  | { kind: "exists"; operator: "_exists" | "_notExists"; query: PreparedSubquery }
  | { kind: "join"; field: string; where: PreparedWhere }
  | {
      kind: "relation";
      field: string;
      operator: ManyRelationQuantifier;
      /** Correlation and trusted condition of the relation. */
      query: PreparedSubquery;
      /** The client condition under the quantifier. */
      condition: PreparedWhere;
    }
  | { kind: "_and" | "_or" | "_not"; items: PreparedWhere[] };
export type PreparedWhere = { predicates: PreparedPredicate[] };
export type PrepareWhereOptions = { maxSubqueryDepth?: number; maxJoinDepth?: number };

function checkScalar(value: unknown, path: string): void {
  if (
    value === null ||
    value === undefined ||
    value instanceof Date ||
    ["string", "number", "boolean", "bigint"].includes(typeof value)
  ) {
    return;
  }
  throw new InvalidFilterError(
    path,
    "Expected a scalar value; descriptors cannot occur inside arrays or scalar operators",
  );
}

export function prepareWhere(
  input: unknown,
  source: QuerySource,
  options: PrepareWhereOptions = {},
): PreparedWhere {
  const maxSubqueryDepth = options.maxSubqueryDepth ?? MAX_SUBQUERY_DEPTH;
  const maxJoinDepth = options.maxJoinDepth ?? 5;
  // Checks for cycles before the recursive traversal and isolates values from mappers.
  const snapshot = copyRuntimeInput(input);

  function subquery(
    value: unknown,
    parent: QuerySource,
    depth: number,
    path: string,
    membership: boolean,
  ): PreparedSubquery {
    const descriptor = getDescriptor(value);
    if (!descriptor) {
      throw new InvalidFilterError(path, "Expected a subquery descriptor");
    }
    if (depth >= maxSubqueryDepth) {
      throw new InvalidFilterError(path, `Maximum subquery depth ${maxSubqueryDepth} exceeded`);
    }
    const select = descriptor.select;
    if (membership || select !== undefined) {
      resolveScalarPath(descriptor.source.schema, select, `${path}.select`);
    }
    const correlate = Object.entries(descriptor.correlate)
      .sort(([a], [b]) => Number(a > b) - Number(a < b))
      .map(([local, value]) => {
        const ref = getOuterRef(value);
        if (!ref || ref.identity !== parent.identity) {
          throw new InvalidFilterError(
            `${path}.correlate.${local}`,
            "Outer reference does not belong to the immediate parent SELECT",
          );
        }
        resolveScalarPath(descriptor.source.schema, local, `${path}.correlate.${local}`, true);
        resolveScalarPath(parent.schema, ref.path, `${path}.correlate.${local}`, true);
        return { local, outer: ref.path };
      });
    return {
      source: descriptor.source,
      select,
      correlate,
      where: visit(
        copyRuntimeInput(descriptor.where, `${path}.where`),
        descriptor.source.schema,
        descriptor.source.mapperScope,
        descriptor.source,
        depth + 1,
        0,
        `${path}.where`,
        "",
      ),
    };
  }

  function relation(
    field: string,
    value: unknown,
    many: ManyRelationScope,
    schema: ObjectSchema,
    subDepth: number,
    path: string,
  ): PreparedPredicate[] {
    if (!isPlainRecord(value) || getDescriptor(value) || getOuterRef(value)) {
      throw new InvalidFilterError(path, "Expected { _some | _every | _none } relation filter");
    }
    if (subDepth >= maxSubqueryDepth) {
      throw new InvalidFilterError(path, `Maximum subquery depth ${maxSubqueryDepth} exceeded`);
    }
    const target = many.source;
    const correlate = Object.entries(many.on)
      // Code point order, as in the other cursor hash projections.
      .toSorted(([a], [b]) => Number(a > b) - Number(a < b))
      .map(([local, outer]) => {
        resolveScalarPath(target.schema, local, `${path}.on.${local}`, true);
        resolveScalarPath(schema, outer, `${path}.on.${local}`, true);
        return { local, outer };
      });
    const predicates: PreparedPredicate[] = [];
    for (const key of Object.keys(value)) {
      const condition = value[key];
      const quantifierPath = `${path}.${key}`;
      if (!isManyRelationQuantifier(key)) {
        throw new InvalidFilterError(quantifierPath, "Expected _some, _every or _none");
      }
      if (condition === null || condition === undefined) {
        continue;
      }
      predicates.push({
        kind: "relation",
        field,
        operator: key,
        query: {
          source: target,
          correlate,
          where: visit(
            copyRuntimeInput(many.where, `${path}.scope`),
            target.schema,
            target.mapperScope,
            target,
            subDepth + 1,
            0,
            `${path}.scope`,
            "",
          ),
        },
        condition: visit(
          condition,
          target.schema,
          target.mapperScope,
          target,
          subDepth + 1,
          0,
          quantifierPath,
          "",
        ),
      });
    }
    return predicates;
  }

  function visit(
    node: unknown,
    schema: ObjectSchema,
    mappers: WhereFieldMapperScope | undefined,
    root: QuerySource,
    subDepth: number,
    joinDepth: number,
    path: string,
    mapperPrefix: string,
  ): PreparedWhere {
    const predicates: PreparedPredicate[] = [];
    if (node === null || node === undefined) {
      return { predicates };
    }
    if (!isPlainRecord(node) || getDescriptor(node) || getOuterRef(node)) {
      throw new InvalidFilterError(path, "Expected a where object");
    }
    if (joinDepth >= maxJoinDepth) {
      throw new JoinDepthExceededError(joinDepth, maxJoinDepth);
    }
    for (const key of Object.keys(node)) {
      const value = node[key];
      const nodePath = `${path}.${key}`;
      if (value === null || value === undefined) {
        continue;
      }
      if (key === "_and" || key === "_or" || key === "_not") {
        if (key !== "_not" && !Array.isArray(value)) {
          throw new InvalidFilterError(nodePath, "Expected an array of where objects");
        }
        const values = key === "_not" ? [value] : (value as unknown[]);
        const items = values
          .map((item, index) =>
            visit(
              item,
              schema,
              mappers,
              root,
              subDepth,
              joinDepth,
              key === "_not" ? nodePath : `${nodePath}[${index}]`,
              mapperPrefix,
            ),
          )
          .filter((item) => item.predicates.length > 0);
        if (items.length) {
          predicates.push({ kind: key, items });
        }
        continue;
      }
      if (key === "_exists" || key === "_notExists") {
        predicates.push({
          kind: "exists",
          operator: key,
          query: subquery(value, root, subDepth, nodePath, false),
        });
        continue;
      }
      if (key.startsWith("_")) {
        throw new InvalidFilterError(nodePath, "Unknown or misplaced where operator");
      }
      const many = mappers?.many?.[key]?.();
      if (many) {
        predicates.push(...relation(key, value, many, schema, subDepth, nodePath));
        continue;
      }
      const field = schema.getField(key);
      if (!field) {
        throw new UnknownFieldError(nodePath);
      }
      if (getDescriptor(value) || getOuterRef(value)) {
        throw new InvalidFilterError(
          nodePath,
          "Descriptors require a membership or EXISTS operator",
        );
      }
      const mapperPath = mapperPrefix ? `${mapperPrefix}.${key}` : key;
      const context = classifyFieldFilter(value, !!field.join, nodePath);
      if (context === "join") {
        const child = visit(
          value,
          field.join!.schema(),
          mappers?.relations[key]?.(),
          root,
          subDepth,
          joinDepth + 1,
          nodePath,
          mapperPath,
        );
        predicates.push({ kind: "join", field: key, where: child });
        continue;
      }
      const rawOperators =
        context === "operators" ? (value as Record<string, unknown>) : { _eq: value };
      // Descriptors are recognized before the array-only validator and before mapping.
      for (const [operator, operand] of Object.entries(rawOperators)) {
        if (
          operand === undefined ||
          (operand === null && operator !== "_is" && operator !== "_isNot")
        ) {
          continue;
        }
        if ((operator === "_in" || operator === "_notIn") && getDescriptor(operand)) {
          continue;
        }
        if (Array.isArray(operand)) {
          operand.forEach((item, index) => checkScalar(item, `${nodePath}.${operator}[${index}]`));
        } else {
          checkScalar(operand, `${nodePath}.${operator}`);
        }
      }
      const activeValue =
        context === "operators"
          ? Object.fromEntries(
              Object.entries(rawOperators).filter(
                ([operator, operand]) =>
                  operand !== undefined &&
                  (operand !== null || operator === "_is" || operator === "_isNot"),
              ),
            )
          : value;
      const mapped = transformFieldFilter(mappers?.mappers[key], mapperPath, key, activeValue);
      const operators =
        context === "operators" ? (mapped as Record<string, unknown>) : { _eq: mapped };
      for (const operator of Object.keys(operators)) {
        const operand = operators[operator];
        const operatorPath = `${nodePath}.${operator}`;
        if (!isOperator(operator)) {
          throw new InvalidFilterError(operatorPath, "Unknown field operator");
        }
        if (
          operand === undefined ||
          (operand === null && operator !== "_is" && operator !== "_isNot")
        ) {
          continue;
        }
        if ((operator === "_in" || operator === "_notIn") && getDescriptor(operand)) {
          predicates.push({
            kind: "membership",
            field: key,
            operator,
            query: subquery(operand, root, subDepth, operatorPath, true),
          });
          continue;
        }
        if (Array.isArray(operand)) {
          operand.forEach((item, index) => checkScalar(item, `${operatorPath}[${index}]`));
        } else {
          checkScalar(operand, operatorPath);
        }
        const validation = validateFilterValue(operator, operand);
        if (!validation.valid) {
          throw new InvalidFilterError(operatorPath, validation.reason ?? "Invalid operand");
        }
        predicates.push({
          kind: "field",
          field: key,
          operator,
          value: copyRuntimeInput(operand, operatorPath),
        });
      }
    }
    return { predicates };
  }
  return visit(snapshot, source.schema, source.mapperScope, source, 0, 0, "where", "");
}
