import { TypePolicy } from "@zaytra/graphql-resolver";
import type {
  QueryAuditActivityLogArgs,
  QueryAuditEntriesArgs,
  QueryOrganizationAuditEntriesArgs,
} from "../../api/graphql-admin/generated/types.js";
import { AuditType } from "./AuditType.js";

@TypePolicy<AuditQueryResolver>({
  resource: "project.audit",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditQueryResolver extends AuditType<Record<string, never>> {
  async auditEntries(args: QueryAuditEntriesArgs) {
    return this.resolvers.auditEntryConnection({
      ...args,
      organizationId: this.$ctx.project.organizationId,
      projectId: this.$ctx.project.id,
    });
  }

  auditActivityLog(args: QueryAuditActivityLogArgs) {
    return this.resolvers.auditActivityConnection({
      ...args,
      organizationId: this.$ctx.project.organizationId,
      projectId: this.$ctx.project.id,
    });
  }
}

@TypePolicy<OrganizationAuditQueryResolver>({
  resource: "org.audit",
  action: "read",
  organizationId: (r) => r.$ctx.organizationId,
  domain: () => "org",
})
export class OrganizationAuditQueryResolver extends AuditType<Record<string, never>> {
  organizationAuditEntries(args: QueryOrganizationAuditEntriesArgs) {
    return this.resolvers.auditEntryConnection({
      ...args,
      organizationId: this.$ctx.organizationId,
      projectId: null,
    });
  }
}
