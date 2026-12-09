import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { mapAuditEntry } from "./AuditEntryMapper.js";
import { AuditType } from "./AuditType.js";

type AuditEntryData = Awaited<ReturnType<typeof mapAuditEntry>>;

@TypePolicy<AuditEntryResolver>({
  resource: "project.audit",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditEntryResolver extends AuditType<string, AuditEntryData> {
  readonly __typename = "AuditEntry" as const;

  async $preload(): Promise<AuditEntryData> {
    const entry = await this.$ctx.loaders.auditEntry.load(this.$props);
    if (!entry) {
      throw new PreloadNotFoundError(`Audit entry with event ID ${this.$props} was not found`);
    }
    const operations = await this.$ctx.loaders.auditEntryOperations.load(this.$props);
    return mapAuditEntry(entry, this.$ctx, operations);
  }

  id() {
    return this.$get("id");
  }

  eventId() {
    return this.$get("eventId");
  }

  sequence() {
    return this.$get("sequence");
  }

  eventType() {
    return this.$get("eventType");
  }

  occurredAt() {
    return this.$get("occurredAt");
  }

  applications() {
    return this.$get("applications");
  }

  recordedAt() {
    return this.$get("recordedAt");
  }

  action() {
    return this.$get("action");
  }

  command() {
    return this.$get("command");
  }

  payload() {
    return this.$get("payload");
  }

  aggregate() {
    return this.$get("aggregate");
  }

  actor() {
    return this.$get("actor");
  }

  operations() {
    return this.$get("operations");
  }

  source() {
    return this.$get("source");
  }
}
