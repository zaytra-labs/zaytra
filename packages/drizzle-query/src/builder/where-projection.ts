import type { Join, ObjectSchema } from "../schema.js";
import { resolveJoinScope } from "./join-scope.js";
import type { PreparedPredicate, PreparedWhere } from "./prepare-where.js";

/** Stable source structure; ref identity is checked separately. */
export function sourceProjection(schema: ObjectSchema, ancestors: ObjectSchema[] = []): unknown {
  const index = ancestors.indexOf(schema);
  if (index !== -1) {
    return { ancestor: index };
  }
  const metadata = schema.table as unknown as Record<symbol, unknown>;
  const view = metadata[Symbol.for("drizzle:ViewBaseConfig")] as
    { schema?: string; originalName?: string; name?: string } | undefined;
  return {
    kind: view ? "view" : "table",
    schema: view?.schema ?? metadata[Symbol.for("drizzle:Schema")] ?? null,
    name:
      view?.originalName ??
      view?.name ??
      metadata[Symbol.for("drizzle:OriginalName")] ??
      schema.tableName,
    fields: Object.fromEntries(
      [...schema.fields.entries()]
        .sort(([a], [b]) => Number(a > b) - Number(a < b))
        .map(([name, field]) => [
          name,
          {
            column: field.column,
            ...(field.join
              ? {
                  join: {
                    type: field.join.type ?? "left",
                    column: field.join.column,
                    composite: field.join.composite ?? [],
                    ...joinScopeProjection(schema, name, field.join, ancestors),
                    source: sourceProjection(field.join.schema(), [...ancestors, schema]),
                  },
                }
              : {}),
          },
        ]),
    ),
  };
}

/**
 * The relation scope is part of the cursor hash: changing it changes the set of rows. The owner and
 * target are passed as ancestors, so that a one-to-many relation back to the owner does not make
 * the projection loop.
 */
function joinScopeProjection(
  owner: ObjectSchema,
  fieldName: string,
  join: Join,
  ancestors: ObjectSchema[],
): object {
  if (!join.on && join.where === undefined) {
    return {};
  }
  const scope = resolveJoinScope(owner, fieldName, join);
  return {
    on: scope.pairs,
    where: scope.where ? whereProjection(scope.where, [...ancestors, owner, join.schema()]) : [],
  };
}

export function whereProjection(where: PreparedWhere, ancestors: ObjectSchema[] = []): unknown {
  return [...where.predicates]
    .sort((a, b) => {
      const key = (p: PreparedPredicate) =>
        `${p.kind}:${"field" in p ? p.field : ""}:${"operator" in p ? p.operator : ""}`;
      return Number(key(a) > key(b)) - Number(key(a) < key(b));
    })
    .map((predicate): unknown => {
      switch (predicate.kind) {
        case "exists":
        case "membership": {
          const { query, ...rest } = predicate;
          return {
            ...rest,
            query: {
              source: sourceProjection(query.source.schema, ancestors),
              select: query.select ?? null,
              correlate: query.correlate,
              where: whereProjection(query.where, ancestors),
            },
          };
        }
        case "join":
          return {
            kind: predicate.kind,
            field: predicate.field,
            where: whereProjection(predicate.where, ancestors),
          };
        case "relation":
          return {
            kind: predicate.kind,
            field: predicate.field,
            operator: predicate.operator,
            query: {
              source: sourceProjection(predicate.query.source.schema, ancestors),
              correlate: predicate.query.correlate,
              where: whereProjection(predicate.query.where, ancestors),
            },
            condition: whereProjection(predicate.condition, ancestors),
          };
        case "_and":
        case "_or":
        case "_not":
          return {
            kind: predicate.kind,
            items: predicate.items.map((item) => whereProjection(item, ancestors)),
          };
        case "field":
          return predicate;
      }
    });
}
