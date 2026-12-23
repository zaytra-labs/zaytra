import { z } from "zod";
import type { UserError } from "../../../kernel/BaseScript.js";

export const fileDeleteSchema = z.object({
  id: z.string().trim().min(1, "id is required"),
  permanent: z.boolean().optional(),
});

export interface FileDeleteParams {
  readonly id: string;
  readonly permanent?: boolean;
}

export interface FileDeleteResult {
  deletedFileId: string | null;
  usage?: import("../../../loaders/FileUsageLoader.js").FileUsageSummary;
  changed: boolean;
  generation?: string;
  userErrors: UserError[];
}
