import { expectTypeOf, it } from "vitest";
import { sql } from "drizzle-orm";
import { integer, pgTable, pgView, text } from "drizzle-orm/pg-core";
import { createQuery, createRelayQuery, createCursorQuery, field } from "../index.js";
import { createQueryBuilder } from "../builder/index.js";
import { createBaseCursorBuilder } from "../cursor/base-builder.js";
import { createRelayBuilder } from "../cursor/relay-builder.js";
import type {
  InferExecuteOptions,
  InferWhere,
  InferRuntimeWhere,
  InferResult,
  SubqueryDescriptor,
  OuterFieldRef,
  InferRelayInput,
  InferCursorInput,
  FieldBuilder,
} from "../index.js";

const rows = pgTable("type_rows", {
  id: integer("id").notNull(),
  label: text("label").notNull(),
  optional: integer("optional"),
});
const automatic = createQuery(rows);
const renamed = createQuery(rows, {
  key: field(rows.id),
  label: field(rows.label),
  optional: field(rows.optional),
});
const view = pgView("type_view").as((qb) =>
  qb.select({ id: rows.id, display: sql<string>`upper(${rows.label})`.as("display") }).from(rows),
);
const viewQuery = createQuery(view);
const left = createQuery(rows, {
  id: field(rows.id),
  target: field(rows.id).leftJoin(renamed, rows.id),
});
const inner = createQuery(rows, {
  id: field(rows.id),
  target: field(rows.id).innerJoin(renamed, rows.id),
});
const full = createQuery(rows, {
  id: field(rows.id),
  target: field(rows.id).fullJoin(renamed, rows.id),
});

it("preserves concrete column types through automatic, renamed, view, joined and fluent declarations", () => {
  expectTypeOf(automatic.subquery({ select: "id" })).toEqualTypeOf<SubqueryDescriptor<number>>();
  expectTypeOf(renamed.subquery({ select: "key" })).toEqualTypeOf<SubqueryDescriptor<number>>();
  expectTypeOf(automatic.subquery({ select: "optional" })).toEqualTypeOf<
    SubqueryDescriptor<number | null>
  >();
  expectTypeOf(automatic.ref("optional")).toEqualTypeOf<OuterFieldRef<number | null>>();
  expectTypeOf(viewQuery.subquery({ select: "display" })).toEqualTypeOf<
    SubqueryDescriptor<string>
  >();
  expectTypeOf(createQuery(view, { alias: field(view.display) }).ref("alias")).toEqualTypeOf<
    OuterFieldRef<string>
  >();
  expectTypeOf(left.subquery({ select: "target.key" })).toEqualTypeOf<
    SubqueryDescriptor<number | null>
  >();
  expectTypeOf(inner.subquery({ select: "target.key" })).toEqualTypeOf<
    SubqueryDescriptor<number>
  >();
  expectTypeOf(full.subquery({ select: "target.key" })).toEqualTypeOf<
    SubqueryDescriptor<number | null>
  >();
  expectTypeOf(full.subquery({ select: "id" })).toEqualTypeOf<SubqueryDescriptor<number | null>>();
  expectTypeOf(
    renamed
      .defaultLimit(3)
      .maxLimit(9)
      .defaultSelect(["label"])
      .include(["key"])
      .exclude(["optional"])
      .defaultOrder({ field: "key", direction: "asc" })
      .maxSubqueryDepth(4)
      .mapWhereField("key", Number)
      .subquery({ select: "key" }),
  ).toEqualTypeOf<SubqueryDescriptor<number>>();
  expectTypeOf(renamed.subquery()).toEqualTypeOf<SubqueryDescriptor<void>>();
  expectTypeOf<InferResult<typeof renamed>>().toEqualTypeOf<typeof rows.$inferSelect>();
});

it("separates runtime operands from serializable resolver input and mapper input", () => {
  const numbers = renamed.subquery({ select: "key" });
  const strings = renamed.subquery({ select: "label" });
  const where = {
    id: { _in: numbers },
    _and: [{ _exists: renamed.subquery({ correlate: { key: automatic.ref("id") } }) }],
  } satisfies InferRuntimeWhere<typeof automatic>;
  const options: InferExecuteOptions<typeof automatic> = {
    where,
    order: [{ field: "id", direction: "asc" }],
    select: ["label"],
  };
  automatic.getSql(options);
  automatic.count({ execute: async () => [] }, { where });
  const relay = createRelayQuery(automatic);
  const cursor = createCursorQuery(automatic);
  const relayInput: InferRelayInput<typeof relay> = { first: 1, where };
  const cursorInput: InferCursorInput<typeof cursor> = { limit: 1, direction: "forward", where };
  relay.getSql(relayInput);
  cursor.getSql(cursorInput);
  automatic.mapWhereField("id", Number).getSql({ where: { id: { _in: ["global-id"] } } });
  left.getSql({ where: { target: { key: { _in: numbers }, _exists: automatic.subquery() } } });
  left.getSql({ where: { target: { _in: numbers } } });
  automatic.getSql({ where: { id: { _in: automatic.subquery({ select: "optional" }) } } });
  // @ts-expect-error incompatible IN column
  automatic.getSql({ where: { id: { _in: strings } } });
  // @ts-expect-error incompatible NOT IN column through JOIN
  left.getSql({ where: { target: { key: { _notIn: strings } } } });
  // @ts-expect-error EXISTS without select is not a projection for IN
  automatic.getSql({ where: { id: { _in: renamed.subquery() } } });
  // @ts-expect-error different types of correlation columns
  renamed.subquery({ correlate: { key: automatic.ref("label") } });
  // @ts-expect-error the public filter accepts only values
  const publicWhere: InferWhere<typeof automatic> = where;
  // @ts-expect-error the runtime operator is not published
  const publicExists: InferWhere<typeof automatic> = { _exists: renamed.subquery() };
  void publicWhere;
  void publicExists;
});

it("rejects nonexistent paths, containers, joined correlations and unsupported options", () => {
  // @ts-expect-error the original name is not declared in the renamed schema
  renamed.subquery({ select: "id" });
  // @ts-expect-error ref uses the declared names
  renamed.ref("id");
  // @ts-expect-error select must be a single column
  automatic.subquery({ select: ["id", "label"] });
  // @ts-expect-error a JOIN container is not a scalar field
  left.subquery({ select: "target" });
  // @ts-expect-error ref through JOIN is not supported
  left.ref("target.key");
  // @ts-expect-error local correlation through JOIN is not supported
  left.subquery({ correlate: { "target.key": automatic.ref("id") } });
  // @ts-expect-error runtime limit is not supported
  automatic.subquery({ select: "id", limit: 1 });
  // @ts-expect-error invalid child where
  left.subquery({ where: { target: { missing: "x" } } });
  // @ts-expect-error _exists is not a scalar operator
  automatic.getSql({ where: { id: { _exists: renamed.subquery() } } });
  const erased: FieldBuilder = field(rows.id);
  const untyped = createQuery(rows, { id: erased });
  // @ts-expect-error lost metadata cannot be replaced with unknown
  untyped.subquery({ select: "id" });
  // @ts-expect-error lost metadata cannot be replaced with unknown
  untyped.ref("id");
});

it("preserves membership column types in low-level query and pagination builders", () => {
  const numbers = automatic.subquery({ select: "id" });
  const strings = automatic.subquery({ select: "label" });
  const schema = renamed.getSchema();
  const query = createQueryBuilder(schema);
  const direct = renamed.getQueryBuilder();
  const base = createBaseCursorBuilder(schema, { cursorType: "row", tieBreaker: "key" });
  const relay = createRelayBuilder(schema, { cursorType: "row", tieBreaker: "key" });
  const where = { key: { _in: numbers, _notIn: numbers } };
  query.buildSelectSql({ where });
  query.buildCountSql({ where });
  query.where(where);
  direct.buildSelectSql({ where });
  base.getSql({ limit: 1, direction: "forward", where });
  relay.getSql({ first: 1, where });
  relay.getQueryBuilder().buildCountSql({ where });
  // @ts-expect-error incompatible column type in low-level SELECT
  query.buildSelectSql({ where: { key: { _in: strings } } });
  // @ts-expect-error incompatible column type in COUNT
  direct.buildCountSql({ where: { key: { _notIn: strings } } });
  // @ts-expect-error incompatible column type in the cursor API
  base.getSql({ limit: 1, direction: "forward", where: { key: { _in: strings } } });
  // @ts-expect-error incompatible column type in the Relay API
  relay.getSql({ first: 1, where: { key: { _notIn: strings } } });
});
