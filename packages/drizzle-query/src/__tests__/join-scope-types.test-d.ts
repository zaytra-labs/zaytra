import { it } from "vitest";
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
import { createQuery, field, type JoinOptions } from "../index.js";

const sections = pgTable("type_sections", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  deletedAt: timestamp("deleted_at"),
});
const tasks = pgTable("type_tasks", {
  id: integer("id").notNull(),
  projectId: text("project_id").notNull(),
  sectionId: integer("section_id"),
});
const sectionQuery = createQuery(sections);

it("types join scope pairs and where by the target fields", () => {
  createQuery(tasks).extend({
    section: field(tasks.sectionId).leftJoin(sectionQuery, sections.id, {
      on: { projectId: "projectId" },
      where: { deletedAt: { _is: null } },
    }),
  });
  field(tasks.sectionId).innerJoin(sectionQuery, sections.id, { on: { id: "id" } });
  field(tasks.sectionId).leftJoin(sectionQuery, sections.id);

  const options: JoinOptions<ReturnType<typeof sectionQuery.getFieldsDef>> = {
    on: { projectId: "projectId" },
  };
  field(tasks.sectionId).fullJoin(sectionQuery, sections.id, options);

  // @ts-expect-error unknown target field in on
  field(tasks.sectionId).leftJoin(sectionQuery, sections.id, { on: { missing: "id" } });
  // @ts-expect-error unknown target field in where
  field(tasks.sectionId).leftJoin(sectionQuery, sections.id, { where: { missing: 1 } });
  // @ts-expect-error defaultWhere was removed
  createQuery(tasks).defaultWhere({ id: 1 });
});
