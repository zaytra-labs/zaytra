import { expectTypeOf, it } from "vitest";
import { integer, pgTable, text } from "drizzle-orm/pg-core";
import {
  createQuery,
  createRelayQuery,
  type BatchOptions,
  type InferRelayInput,
  type RelayQueryResult,
} from "../index.js";

const rows = pgTable("batch_types", {
  id: integer("id").notNull(),
  parentId: text("parent_id").notNull(),
});
const relay = createRelayQuery(createQuery(rows).maxLimit(20));
const db = { execute: async () => [] };

it("infers batch inputs, result nodes and positional errors from the Relay query", () => {
  const inputs: readonly InferRelayInput<typeof relay>[] = [{ first: 1, where: { parentId: "p" } }];
  const options: BatchOptions = { maxBatchSize: 10 };
  expectTypeOf(relay.executeBatch(db, inputs, options)).toEqualTypeOf<
    Promise<Array<RelayQueryResult<typeof rows.$inferSelect> | Error>>
  >();
  expectTypeOf(relay.countBatch(db, [{ where: { parentId: "p" } }], options)).toEqualTypeOf<
    Promise<Array<number | Error>>
  >();
  // @ts-expect-error unknown filter field
  relay.executeBatch(db, [{ first: 1, where: { missing: "p" } }]);
  // @ts-expect-error unknown order field
  relay.executeBatch(db, [{ first: 1, orderBy: [{ field: "missing", direction: "asc" }] }]);
  // @ts-expect-error count has no pagination contract
  relay.countBatch(db, [{ first: 1 }]);
});
