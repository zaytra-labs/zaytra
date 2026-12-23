import { BaseScript, Transactional } from "../../../kernel/BaseScript.js";
import { projectCommand } from "../../mutationAuthorization.js";
import type { AggregateMutationAuditChange } from "@zaytra/event-contracts";
import { nameTaken, notFound } from "../../../services/project/projectErrors.js";
import {
  identityPath,
  type ProjectUpdateParams,
  type ProjectUpdateStepResult,
} from "../dto/index.js";

export class ProjectUpdateScript extends BaseScript<ProjectUpdateParams, ProjectUpdateStepResult> {
  @Transactional()
  protected async execute({
    context,
    access,
    identity,
  }: ProjectUpdateParams): Promise<ProjectUpdateStepResult> {
    const { projectId } = context;
    const { project } = this.repository;
    const decision = await projectCommand(
      this.repository,
      this.context,
      context,
      access,
      "projectUpdate",
    );
    if (decision.kind === "rejected") {
      return {
        result: { projectId: null, applied: false, userErrors: [decision.error] },
        changes: [],
      };
    }
    const row = decision.authorization.snapshot.projects.find((p) => p.id === projectId);
    if (!row) {
      return { result: notFound(), changes: [] };
    }
    const changes: AggregateMutationAuditChange[] = [];
    if (row.name !== identity.name) {
      changes.push({
        path: "name",
        kind: "SET",
        before: { state: "VISIBLE", value: row.name },
        after: { state: "VISIBLE", value: identity.name },
      });
    }
    if (row.displayName !== identity.displayName) {
      changes.push({
        path: "displayName",
        kind: "SET",
        before: { state: "OMITTED" },
        after: { state: "OMITTED" },
      });
    }
    if (changes.length && !(await project.update(row, identity))) {
      return { result: nameTaken(identityPath), changes: [] };
    }
    return { result: { projectId, applied: changes.length > 0, userErrors: [] }, changes };
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
