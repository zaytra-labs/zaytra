import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { mapAuditEntry, mapAuditOperations } from "./AuditEntryMapper.js";
import { AuditType } from "./AuditType.js";

type AuditEntryData = Awaited<ReturnType<typeof mapAuditEntry>>;

abstract class HistoryEntryResolver extends AuditType<string, AuditEntryData> {
  protected abstract get entryLoader(): ServiceLoaders["auditEntry"];
  protected abstract get operationsLoader(): ServiceLoaders["auditEntryOperations"];
  readonly __typename = "AuditEntry" as const;

  async $preload(): Promise<AuditEntryData> {
    const entry = await this.entryLoader.load(this.$props);
    if (!entry) {
      throw new PreloadNotFoundError(`Audit entry with event ID ${this.$props} was not found`);
    }
    return mapAuditEntry(entry, this.$ctx, []);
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

  scope() {
    return this.$get("scope");
  }
  commandId() {
    return this.$get("commandId");
  }
  groupId() {
    return this.$get("groupId");
  }

  aggregate() {
    return this.$get("aggregate");
  }

  actor() {
    return this.$get("actor");
  }

  async operations() {
    await this.$data;
    return mapAuditOperations(await this.operationsLoader.load(this.$props));
  }

  source() {
    return this.$get("source");
  }
}

type ServiceLoaders = import("../../loaders/Loader.js").Loader;
@TypePolicy<AuditEntryResolver>({
  resource: "project.audit",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditEntryResolver extends HistoryEntryResolver {
  protected get entryLoader() {
    return this.$ctx.loaders.auditEntry;
  }
  protected get operationsLoader() {
    return this.$ctx.loaders.auditEntryOperations;
  }
}

@TypePolicy<OrganizationEntryResolver>({
  resource: "org.audit",
  action: "read",
  organizationId: (r) => r.$ctx.organizationId,
  domain: () => "org",
})
export class OrganizationEntryResolver extends HistoryEntryResolver {
  protected get entryLoader() {
    return this.$ctx.loaders.organizationEntry.entry;
  }
  protected get operationsLoader() {
    return this.$ctx.loaders.organizationEntry.operations;
  }
}
