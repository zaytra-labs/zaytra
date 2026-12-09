import type {
  AuditConnectionInput,
  AuditConnectionResult,
} from "../../repositories/AuditEntryRepository.js";
import { BaseConnectionResolver } from "./connection/BaseConnectionResolver.js";

export class AuditEntryConnectionResolver extends BaseConnectionResolver<AuditConnectionInput> {
  $preload(): Promise<AuditConnectionResult> {
    return this.$ctx.kernel.repository.entries.getConnection(this.$props);
  }

  protected createNodeResolver(nodeId: string) {
    return this.resolvers.auditEntry(nodeId);
  }
}
