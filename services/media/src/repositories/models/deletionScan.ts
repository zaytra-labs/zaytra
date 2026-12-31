import { dateTimeColumn } from "@zaytra/drizzle-query";
import { sql } from "drizzle-orm";
import { bigint, boolean, check, uuid } from "drizzle-orm/pg-core";
import { mediaSchema } from "./schema.js";

export const deletionScan = mediaSchema.table(
  "deletion_scan",
  {
    singleton: boolean("singleton").primaryKey().default(true),
    afterStartedAt: dateTimeColumn("after_started_at"),
    afterFileId: uuid("after_file_id"),
    revision: bigint("revision", { mode: "bigint" }).notNull().default(0n),
  },
  () => [
    check("deletion_scan_singleton_check", sql`singleton`),
    check("deletion_scan_position", sql`(after_started_at IS NULL) = (after_file_id IS NULL)`),
  ],
);
