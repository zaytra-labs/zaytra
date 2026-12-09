import type { UserError } from "@zaytra/service-runtime";
import type { Project } from "../../../repositories/index.js";

export interface ProjectPayload {
  project: Project | null;
  userErrors: UserError[];
}
