import { uuid, integer } from "drizzle-orm/pg-core";
import { mediaSchema } from "./schema";
export const fileUsageFilter = mediaSchema
  .view("file_usage_filter", {
    fileId: uuid("file_id").notNull(),
    count: integer("count").notNull(),
  })
  .existing();
