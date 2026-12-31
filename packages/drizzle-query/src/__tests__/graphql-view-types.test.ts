import { describe, expect, it } from "vitest";
import {
  boolean,
  integer,
  date,
  pgMaterializedView,
  pgTable,
  pgView,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { createQuery, createRelayQuery, generateWhereInputType } from "../index.js";

const entities = pgTable("filter_type_entities", {
  id: uuid("id").notNull(),
  label: text("label").notNull(),
  sortIndex: integer("sort_index").notNull(),
  enabled: boolean("enabled").notNull(),
  day: date("day"),
  instant: timestamp("instant", { withTimezone: true }),
  createdAt: timestamp("created_at", { mode: "string" }).notNull(),
});
const view = pgView("filter_type_view").as((qb) => qb.select().from(entities));
const materializedView = pgMaterializedView("filter_type_materialized_view").as((qb) =>
  qb.select().from(entities),
);
const renamedView = pgView("filter_type_renamed_view").as((qb) =>
  qb.select({ entityId: entities.id, position: entities.sortIndex }).from(entities),
);

describe("GraphQL where types for views", () => {
  it.each([entities, view, materializedView])("preserves source column filter types", (source) => {
    const sdl = generateWhereInputType(createQuery(source), "Entity");
    for (const definition of [
      "id: IDFilter",
      "label: StringFilter",
      "sortIndex: IntFilter",
      "enabled: BooleanFilter",
      "createdAt: LocalDateTimeFilter",
      "day: CalendarDateFilter",
      "instant: DateTimeFilter",
    ]) {
      expect(sdl).toContain(definition);
    }
  });

  it("uses selected field names and types through a relay query", () => {
    const sdl = generateWhereInputType(
      createRelayQuery(createQuery(renamedView), { tieBreaker: "entityId" }),
      "Entity",
    );
    expect(sdl).toContain("entityId: IDFilter");
    expect(sdl).toContain("position: IntFilter");
  });
});
