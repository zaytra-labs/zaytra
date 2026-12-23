import type {
  AuditActivityConnectionInput,
  AuditActivityConnectionResult,
} from "../../repositories/AuditActivityRepository.js";
import { validTarget } from "../../comments/CreateComment.js";
import { decodeAuditIdentity } from "../../repositories/global-id-where-mappers.js";
import { BaseConnectionResolver } from "./connection/BaseConnectionResolver.js";

export class AuditActivityConnectionResolver extends BaseConnectionResolver<AuditActivityConnectionInput> {
  async canComment() {
    if (
      !(await this.authProvider.authorize({
        resource: "project.comments",
        action: "write",
        organizationId: this.$ctx.project.organizationId,
        domain: `project:${this.$ctx.project.id}`,
      }))
    ) {
      return false;
    }
    try {
      return await validTarget(this.$ctx, decodeAuditIdentity(this.$props.entityId));
    } catch {
      return false;
    }
  }

  protected loadPage(): Promise<AuditActivityConnectionResult> {
    return this.$ctx.kernel.repository.activity.getConnection({
      ...this.$props,
      includeCount: this.includeCount,
    });
  }

  protected createNodeResolver(nodeId: string) {
    const separator = nodeId.indexOf(":");
    const type = nodeId.slice(0, separator);
    const referenceId = nodeId.slice(separator + 1);
    if (type === "ENTRY") {
      return this.resolvers.auditEntry(referenceId);
    }
    if (type === "COMMENT") {
      return this.resolvers.auditComment(referenceId);
    }
    throw new Error(`Unknown audit activity item type: ${type}`);
  }
}
