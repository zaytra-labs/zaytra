import { ServiceWorkflow, TransactionalStep, runtimeOf } from "zaytra/service";
import { createExport, type ExportRequest } from "../export.js";
import { Workflow, Policy } from "zaytra/runtime";
export class ExportReportWorkflow extends ServiceWorkflow<ExportRequest, string> {
  @Workflow("exportReport", { queue: "aggregate_mutations", authorization: "tenant" })
  @Policy({
    domain: "org",
    organizationPath: "organizationId",
    resource: "org.reports",
    action: "write",
  })
  async run(input: ExportRequest) {
    const auth = this.ctx.execution?.authorization;
    if (
      auth?.kind !== "tenant" ||
      auth.organizationId !== input.organizationId ||
      auth.subject !== input.actor
    )
      throw Error("FORBIDDEN");
    return this.create(input);
  }

  @TransactionalStep()
  private async create(input: ExportRequest) {
    return createExport(runtimeOf(this).txManager.getConnection(), this.ctx.limits, input);
  }
}
