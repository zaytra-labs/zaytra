import { dateTimeColumn } from "@zaytra/drizzle-query";
import { uuid, varchar, text, integer, index } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { mediaSchema } from "./schema";

export const buckets = mediaSchema.table(
  "buckets",
  {
    id: uuid("id").primaryKey(),
    projectId: uuid("project_id"),
    bucketName: varchar("bucket_name", { length: 63 }).notNull().unique(),
    region: varchar("region", { length: 32 }).notNull().default("us-east-1"),
    status: varchar("status", { length: 16 }).notNull().default("active"),
    priority: integer("priority").notNull().default(0),
    endpointUrl: text("endpoint_url"),
    createdAt: dateTimeColumn("created_at").notNull().defaultNow(),
    updatedAt: dateTimeColumn("updated_at").notNull().defaultNow(),
    archivedAt: dateTimeColumn("archived_at"),
    deletedAt: dateTimeColumn("deleted_at"),
  },
  (table) => [
    index("idx_buckets_project_id").on(table.projectId),
    index("idx_buckets_status")
      .on(table.status)
      .where(sql`deleted_at IS NULL`),
  ],
);

export type Bucket = typeof buckets.$inferSelect;
export type NewBucket = typeof buckets.$inferInsert;
