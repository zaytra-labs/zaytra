import type {
  AuditActivityConnectionInput,
  AuditActivityConnectionResult,
} from "../../repositories/AuditActivityRepository.js";
import { BaseConnectionResolver } from "./connection/BaseConnectionResolver.js";

export class AuditActivityConnectionResolver extends BaseConnectionResolver<AuditActivityConnectionInput> {
  $preload(): Promise<AuditActivityConnectionResult> {
    return this.$ctx.kernel.repository.activity.getConnection(this.$props);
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
