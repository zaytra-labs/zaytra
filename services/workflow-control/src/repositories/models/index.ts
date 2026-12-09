import { sql } from "drizzle-orm";
import {
  pgSchema,
  uuid,
  text,
  boolean,
  integer,
  jsonb,
  timestamp,
  primaryKey,
  unique,
  foreignKey,
  check,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const workflowControlSchema = pgSchema("workflow_control");

export const application = workflowControlSchema.table(
  "application",
  {
    id: uuid("id").notNull(),
    name: text("name").notNull(),
    environment: text("environment").notNull(),
    databaseRef: text("database_ref").notNull(),
    systemSchema: text("system_schema").notNull().default("dbos"),
    enabled: boolean("enabled").notNull().default(true),
    executorTimeoutSeconds: integer("executor_timeout_seconds").notNull().default(60),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ name: "application_pkey", columns: [t.id] }),
    unique("application_unique_0").on(t.environment, t.databaseRef, t.systemSchema, t.name),
    check("application_timeout_positive", sql`executor_timeout_seconds > 0`),
    check(
      "application_identity_nonempty",
      sql`btrim(name) <> '' AND btrim(environment) <> '' AND btrim(database_ref) <> '' AND btrim(system_schema) <> ''`,
    ),
  ],
);
export type Application = typeof application.$inferSelect;
export type NewApplication = typeof application.$inferInsert;

export const executor = workflowControlSchema.table(
  "executor",
  {
    applicationId: uuid("application_id").notNull(),
    id: uuid("id").notNull(),
    executorId: text("executor_id").notNull(),
    applicationVersion: text("application_version").notNull(),
    runtime: text("runtime").notNull(),
    instance: text("instance").notNull(),
    state: text("state").notNull().default("CONNECTED"),
    capabilities: jsonb("capabilities").notNull().default({}),
    registeredAt: timestamp("registered_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    disconnectedAt: timestamp("disconnected_at", { withTimezone: true, mode: "string" }),
    retiredAt: timestamp("retired_at", { withTimezone: true, mode: "string" }),
  },
  (t) => [
    primaryKey({ name: "executor_pkey", columns: [t.applicationId, t.id] }),
    unique("executor_id_unique").on(t.id),
    unique("executor_identity_unique").on(t.applicationId, t.id, t.executorId),
    foreignKey({
      name: "executor_fk_0",
      columns: [t.applicationId],
      foreignColumns: [application.id],
    }).onDelete("restrict"),
    check("executor_state_valid", sql`state IN ('CONNECTED', 'DISCONNECTED', 'DEAD', 'RETIRED')`),
    check("executor_retirement_valid", sql`(state = 'RETIRED') = (retired_at IS NOT NULL)`),
    check("executor_capabilities_object", sql`jsonb_typeof(capabilities) = 'object'`),
    check("executor_heartbeat_order", sql`last_heartbeat_at >= registered_at`),
    check(
      "executor_identity_nonempty",
      sql`btrim(executor_id) <> '' AND btrim(application_version) <> '' AND btrim(runtime) <> '' AND btrim(instance) <> ''`,
    ),
    uniqueIndex("executor_live_identity_idx")
      .on(t.applicationId, t.executorId)
      .where(sql`retired_at IS NULL`),
    index("executor_live_state_idx")
      .on(t.applicationId)
      .where(sql`state IN ('CONNECTED', 'DISCONNECTED')`),
  ],
);
export type Executor = typeof executor.$inferSelect;
export type NewExecutor = typeof executor.$inferInsert;
