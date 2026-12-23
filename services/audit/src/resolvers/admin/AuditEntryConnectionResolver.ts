import type {
  AuditConnectionInput,
  AuditConnectionResult,
} from "../../repositories/AuditEntryRepository.js";
import { BaseConnectionResolver } from "./connection/BaseConnectionResolver.js";

export class AuditEntryConnectionResolver extends BaseConnectionResolver<AuditConnectionInput> {
  protected loadPage(): Promise<AuditConnectionResult> {
    return this.$ctx.kernel.repository.entries.getConnection({
      ...this.$props,
      includeCount: this.includeCount,
    });
  }

  protected createNodeResolver(nodeId: string) {
    return this.$props.projectId === null
      ? this.resolvers.organizationEntry(nodeId)
      : this.resolvers.auditEntry(nodeId);
  }
}
