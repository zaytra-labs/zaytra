import type { UserError } from "../../../kernel/BaseScript.js";
import type { FileWorkflowContext } from "../../file-update/dto/index.js";

export interface FileDeleteWorkflowInput {
  readonly fileId: string;
  readonly permanent: boolean;
  readonly context: FileWorkflowContext;
}

export interface FileDeleteWorkflowResult {
  readonly deletedFileId: string | null;
  usage?: import("../../../loaders/FileUsageLoader.js").FileUsageSummary;
  readonly userErrors: readonly UserError[];
}
